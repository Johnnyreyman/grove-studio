const { execFile } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function exec(command, args, timeout = 8000) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout, encoding: "utf8" }, (error, stdout, stderr) => {
      resolve({
        ok: !error,
        code: error && typeof error.code === "number" ? error.code : 0,
        stdout: stdout || "",
        stderr: stderr || "",
        error: error ? String(error.message || error) : "",
      });
    });
  });
}

function decodeMount(value) {
  return value
    .replace(/\\040/g, " ")
    .replace(/\\011/g, "\t")
    .replace(/\\012/g, "\n")
    .replace(/\\134/g, "\\");
}

async function findAdb() {
  const which = await exec("which", ["adb"]);
  const fromPath = which.ok ? which.stdout.trim().split("\n")[0] : "";
  const candidates = [fromPath, "/usr/bin/adb", "/usr/local/bin/adb"].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
}

async function adbDevices(adb) {
  if (!adb) return [];
  const listed = await exec(adb, ["devices", "-l"]);
  if (!listed.ok && !listed.stdout) return [];
  const devices = [];
  for (const line of listed.stdout.split("\n").slice(1)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("*") || trimmed.startsWith("List of")) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 2) continue;
    const [serial, state, ...rest] = parts;
    if (!["device", "unauthorized", "offline"].includes(state)) continue;
    const model = rest.find((part) => part.startsWith("model:"))?.slice(6).replaceAll("_", " ");
    const product = rest.find((part) => part.startsWith("product:"))?.slice(8);
    devices.push({
      serial,
      state,
      model: model || product || "Android phone",
    });
  }
  return devices;
}

async function reversePorts(adb, serial, ports) {
  const results = [];
  for (const port of ports) {
    const result = await exec(adb, ["-s", serial, "reverse", `tcp:${port}`, `tcp:${port}`]);
    results.push({ port, ok: result.ok, detail: (result.stderr || result.stdout || result.error).trim() });
  }
  return results;
}

async function removeReverse(adb, serial, ports) {
  if (!adb) return;
  for (const port of ports) {
    await exec(adb, ["-s", serial, "reverse", "--remove", `tcp:${port}`]);
  }
}

async function openUrl(adb, serial, url) {
  const generic = await exec(adb, [
    "-s",
    serial,
    "shell",
    "am",
    "start",
    "-a",
    "android.intent.action.VIEW",
    "-d",
    url,
  ]);
  if (generic.ok && !/Error:|does not exist/i.test(`${generic.stdout}\n${generic.stderr}`)) {
    return { ok: true, message: "Opened Grove Field on the phone." };
  }
  const chrome = await exec(adb, [
    "-s",
    serial,
    "shell",
    "am",
    "start",
    "-n",
    "com.android.chrome/com.google.android.apps.chrome.Main",
    "-a",
    "android.intent.action.VIEW",
    "-d",
    url,
  ]);
  if (chrome.ok && !/Error:/i.test(`${chrome.stdout}\n${chrome.stderr}`)) {
    return { ok: true, message: "Opened Grove Field in Chrome." };
  }
  const detail = (chrome.stderr || generic.stderr || generic.error || "The phone didn’t open a browser.").trim();
  return { ok: false, message: detail };
}

async function pushFile(adb, serial, local, remote) {
  const dir = path.posix.dirname(remote);
  await exec(adb, ["-s", serial, "shell", "mkdir", "-p", dir]);
  const result = await exec(adb, ["-s", serial, "push", local, remote], 30000);
  return {
    ok: result.ok,
    message: result.ok ? `Pushed to ${remote}` : (result.stderr || result.error || "Push failed.").trim(),
  };
}

async function pullFile(adb, serial, remote, local) {
  fs.mkdirSync(path.dirname(local), { recursive: true });
  const result = await exec(adb, ["-s", serial, "pull", remote, local], 30000);
  return {
    ok: result.ok && fs.existsSync(local),
    message: result.ok ? "Pulled notes from the phone." : (result.stderr || result.error || "Nothing to pull.").trim(),
  };
}

function listMounts() {
  let table = "";
  try {
    table = fs.readFileSync("/proc/mounts", "utf8");
  } catch {
    return [];
  }
  const user = os.userInfo().username;
  const uid = typeof process.getuid === "function" ? process.getuid() : 1000;
  const found = [];
  const seen = new Set();
  for (const line of table.split("\n")) {
    const parts = line.split(" ");
    if (parts.length < 3) continue;
    const mountpoint = decodeMount(parts[1] || "");
    const fstype = parts[2] || "";
    const source = parts[0] || "";
    const hint = `${mountpoint} ${fstype} ${source}`.toLowerCase();
    const underMedia =
      mountpoint.startsWith(`/media/${user}/`) ||
      mountpoint.startsWith(`/run/media/${user}/`) ||
      mountpoint.startsWith(`/run/user/${uid}/gvfs/`) ||
      mountpoint.startsWith("/mnt/");
    const phoneish = /mtp|gphoto|android|gvfsd|ifuse|iphone|jmtp/.test(hint);
    if (!underMedia && !phoneish) continue;
    if (mountpoint === "/mnt" || seen.has(mountpoint)) continue;
    seen.add(mountpoint);
    found.push({
      path: mountpoint,
      label: path.basename(mountpoint) || mountpoint,
      kind: phoneish ? "phone" : "volume",
    });
  }
  return found;
}

function listTether() {
  const nets = os.networkInterfaces();
  const hits = [];
  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    let driver = "";
    try {
      driver = path.basename(fs.readlinkSync(`/sys/class/net/${name}/device/driver`));
    } catch {
      driver = "";
    }
    const usbName = name.toLowerCase().startsWith("usb") || /rndis|ncm/.test(name.toLowerCase());
    const usbDriver = /rndis|cdc_ncm|cdc_ether|cdc_subset|ipheth/.test(driver);
    if (!usbName && !usbDriver) continue;
    for (const addr of addrs) {
      if (addr.family === "IPv4" && !addr.internal) {
        hits.push({ name, address: addr.address, driver: driver || name });
      }
    }
  }
  return hits;
}

module.exports = {
  exec,
  findAdb,
  adbDevices,
  reversePorts,
  removeReverse,
  openUrl,
  pushFile,
  pullFile,
  listMounts,
  listTether,
};
