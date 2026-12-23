const { app, BrowserWindow, clipboard, dialog, ipcMain } = require("electron");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { applyFieldSync, bundleFrom, mergeSave, readLibrary, writeLibrary } = require("./library.cjs");
const usb = require("./usb.cjs");

const SYNC_PORT = 17420;
const FIELD_PORT = 17421;
function fieldRoot() {
  if (app.isPackaged) return path.join(process.resourcesPath, "field");
  return path.resolve(__dirname, "../../field/dist");
}
const PHONE_DIR = "/sdcard/Download/Grove";

let mainWindow = null;
let libraryFile = "";
let cableFile = "";
let library = null;
let writeChain = Promise.resolve();
const servers = [];
const boundHosts = new Set();
const log = [];
let lastField = null;
let code = "";
let polling = null;

function note(message) {
  log.unshift({ at: new Date().toISOString(), message });
  if (log.length > 12) log.pop();
  broadcastStatus();
}

function loadCode() {
  try {
    const saved = JSON.parse(fs.readFileSync(cableFile, "utf8"));
    if (typeof saved.code === "string" && saved.code.length >= 4) return saved.code;
  } catch {
    // First launch mints a code.
  }
  return mintCode();
}

function mintCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(6);
  let next = "";
  for (const byte of bytes) next += alphabet[byte % alphabet.length];
  return next;
}

function saveCode(next) {
  code = next;
  fs.mkdirSync(path.dirname(cableFile), { recursive: true });
  fs.writeFileSync(cableFile, JSON.stringify({ code }, null, 2));
}

function codesMatch(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

function fieldReady() {
  return fs.existsSync(path.join(fieldRoot(), "index.html"));
}

function statusPayload() {
  return {
    code,
    fieldReady: fieldReady(),
    fieldUrl: `http://127.0.0.1:${FIELD_PORT}/`,
    syncUrl: `http://127.0.0.1:${SYNC_PORT}/`,
    hostname: os.hostname(),
    lastField,
    log,
  };
}

function broadcastStatus() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("grove:status", statusPayload());
  }
}

function broadcastLibrary() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("grove:library", library);
  }
}

function enqueue(mutator) {
  const run = writeChain.then(async () => {
    const next = await mutator(library);
    library = next;
    writeLibrary(libraryFile, library);
    broadcastLibrary();
    return library;
  });
  writeChain = run.then(() => {}, () => {});
  return run;
}

function readBody(req, limit = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("That sync is too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(res, status, body, origin) {
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": origin || "*",
    "access-control-allow-headers": "content-type, x-grove-code, x-grove-device",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "cache-control": "no-store",
  };
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

function mimeFor(file) {
  const ext = path.extname(file).toLowerCase();
  const table = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
    ".webmanifest": "application/manifest+json",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".txt": "text/plain; charset=utf-8",
  };
  return table[ext] || "application/octet-stream";
}

function startFieldServer(host = "127.0.0.1") {
  if (boundHosts.has(`field:${host}`)) return;
  boundHosts.add(`field:${host}`);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const requested = decodeURIComponent(url.pathname);
    const relative = requested === "/" ? "index.html" : requested.replace(/^\/+/, "");
    const root = path.resolve(fieldRoot());
    const file = path.resolve(root, relative);
    if (file !== root && !file.startsWith(root + path.sep)) {
      res.writeHead(403);
      res.end("No");
      return;
    }
    const serve = (target) => {
      fs.readFile(target, (error, data) => {
        if (error) {
          res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
          res.end(app.isPackaged ? "Grove Field is missing from this AppImage." : "Grove Field isn’t built yet. From the project folder, run: npm run build -w @grove/field");
          return;
        }
        res.writeHead(200, {
          "content-type": mimeFor(target),
          "cache-control": target.endsWith("index.html") || target.endsWith("sw.js") ? "no-cache" : "public, max-age=3600",
        });
        res.end(data);
      });
    };
    fs.stat(file, (error, stat) => {
      if (!error && stat.isFile()) {
        serve(file);
        return;
      }
      if (path.extname(relative)) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      serve(path.join(root, "index.html"));
    });
  });
  server.on("error", (error) => note(`Field app on ${host}:${FIELD_PORT} — ${error.message}`));
  server.listen(FIELD_PORT, host);
  servers.push(server);
}

function startSyncServer(host) {
  if (boundHosts.has(`sync:${host}`)) return;
  boundHosts.add(`sync:${host}`);
  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin || "*";
    if (req.method === "OPTIONS") {
      sendJson(res, 204, {}, origin);
      return;
    }
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (req.method === "GET" && (url.pathname === "/v1/health" || url.pathname === "/health")) {
      const device = String(req.headers["x-grove-device"] || "");
      if (device) {
        lastField = { name: device, at: new Date().toISOString() };
        broadcastStatus();
      }
      sendJson(res, 200, {
        ok: true,
        app: "grove-studio",
        name: library?.deviceName || os.hostname(),
        needsCode: true,
      }, origin);
      return;
    }
    if (req.method === "POST" && url.pathname === "/v1/sync") {
      try {
        const raw = await readBody(req);
        const request = JSON.parse(raw || "{}");
        const presented = req.headers["x-grove-code"] || request.code;
        if (!codesMatch(presented, code)) {
          sendJson(res, 401, { ok: false, error: "That cable code doesn’t match Grove Studio." }, origin);
          return;
        }
        const deviceName = request.device?.name || "Phone";
        let adopted = 0;
        let accepted = 0;
        const result = await enqueue((current) => {
          const applied = applyFieldSync(current, request);
          adopted = applied.adoptedProfiles;
          accepted = applied.acceptedRuns;
          return applied.library;
        });
        lastField = { name: deviceName, at: new Date().toISOString() };
        const bits = [];
        if (adopted) bits.push(`${adopted} tree${adopted === 1 ? "" : "s"} from the phone`);
        if (accepted) bits.push(`${accepted} run${accepted === 1 ? "" : "s"}`);
        note(bits.length ? `${deviceName} sent ${bits.join(" and ")}.` : `${deviceName} synced. Trees are on the phone.`);
        sendJson(res, 200, {
          ok: true,
          studio: { id: result.deviceId, name: result.deviceName, role: "studio" },
          profiles: result.profiles,
          tombstones: result.tombstones,
          runs: result.runs,
          adoptedProfiles: adopted,
          acceptedRuns: accepted,
        }, origin);
      } catch (error) {
        sendJson(res, 400, {
          ok: false,
          error: error instanceof Error ? error.message : "Could not read that sync.",
        }, origin);
      }
      return;
    }
    sendJson(res, 404, { ok: false, error: "Not a Grove cable endpoint." }, origin);
  });
  server.on("error", (error) => note(`Cable on ${host}:${SYNC_PORT} — ${error.message}`));
  server.listen(SYNC_PORT, host);
  servers.push(server);
  return server;
}

async function refreshUsb() {
  const adb = await usb.findAdb();
  const devices = await usb.adbDevices(adb);
  const ready = devices.filter((device) => device.state === "device");
  for (const device of ready) {
    const reversed = await usb.reversePorts(adb, device.serial, [SYNC_PORT, FIELD_PORT]);
    device.reversed = reversed.every((item) => item.ok);
    if (!device.reversed) device.reverseError = reversed.find((item) => !item.ok)?.detail || "adb reverse failed";
  }
  return {
    ...statusPayload(),
    adbPath: adb,
    devices,
    mounts: usb.listMounts(),
    tether: usb.listTether(),
  };
}

function listenOnTether(tether) {
  for (const item of tether || []) {
    if (!item?.address) continue;
    try {
      startSyncServer(item.address);
      startFieldServer(item.address);
    } catch (error) {
      note(error instanceof Error ? error.message : `Could not listen on ${item.address}.`);
    }
  }
}

function slug(name) {
  return String(name || "tree")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "tree";
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1080,
    minHeight: 680,
    backgroundColor: "#e7e0d4",
    title: "Grove Studio",
    autoHideMenuBar: true,
    icon: path.join(__dirname, "../build/icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  if (process.env.GROVE_DEV === "1") {
    mainWindow.loadURL("http://127.0.0.1:5173");
  } else {
    mainWindow.loadFile(path.join(__dirname, "../dist/index.html"));
  }
}

function registerIpc() {
  ipcMain.handle("grove:load", () => library);
  ipcMain.handle("grove:save", (_event, incoming) => enqueue((current) => mergeSave(current, incoming)));
  ipcMain.handle("grove:status", () => refreshUsb());
  ipcMain.handle("grove:new-code", () => {
    saveCode(mintCode());
    note("Cable code changed. The phone will need the new code.");
    return code;
  });
  ipcMain.handle("grove:open-phone", async (_event, serial) => {
    const adb = await usb.findAdb();
    if (!adb) return { ok: false, message: "adb isn’t installed, so Grove can’t see the phone over USB." };
    if (!fieldReady()) {
      return { ok: false, message: app.isPackaged ? "Grove Field is missing from this AppImage." : "Grove Field isn’t built yet. Run npm run build -w @grove/field, then try again." };
    }
    const devices = (await usb.adbDevices(adb)).filter((device) => device.state === "device");
    const device = devices.find((item) => item.serial === serial) || devices[0];
    if (!device) {
      const locked = (await usb.adbDevices(adb)).find((item) => item.state === "unauthorized");
      return {
        ok: false,
        message: locked
          ? "The phone is plugged in, but USB debugging isn’t allowed yet. Unlock it and accept the prompt."
          : "No phone is authorized over USB. Plug it in, enable USB debugging, and accept the prompt.",
      };
    }
    await usb.reversePorts(adb, device.serial, [SYNC_PORT, FIELD_PORT]);
    const url = `http://127.0.0.1:${FIELD_PORT}/?cable=${code}`;
    const opened = await usb.openUrl(adb, device.serial, url);
    note(opened.ok ? `Opened Grove Field on ${device.model}.` : opened.message);
    return opened;
  });
  ipcMain.handle("grove:push-phone", async (_event, serial) => {
    const adb = await usb.findAdb();
    const devices = adb ? (await usb.adbDevices(adb)).filter((device) => device.state === "device") : [];
    const device = devices.find((item) => item.serial === serial) || devices[0];
    if (!adb || !device) return { ok: false, message: "No authorized phone to push to." };
    const tmp = path.join(app.getPath("temp"), "grove-studio.json");
    fs.writeFileSync(tmp, JSON.stringify(bundleFrom(library), null, 2));
    const pushed = await usb.pushFile(adb, device.serial, tmp, `${PHONE_DIR}/grove-studio.json`);
    note(pushed.ok ? `Left a copy of the trees in the phone’s Download/Grove folder.` : pushed.message);
    return pushed;
  });
  ipcMain.handle("grove:pull-phone", async (_event, serial) => {
    const adb = await usb.findAdb();
    const devices = adb ? (await usb.adbDevices(adb)).filter((device) => device.state === "device") : [];
    const device = devices.find((item) => item.serial === serial) || devices[0];
    if (!adb || !device) return { ok: false, message: "No authorized phone to pull from." };
    const tmp = path.join(app.getPath("temp"), "grove-field.json");
    const pulled = await usb.pullFile(adb, device.serial, `${PHONE_DIR}/grove-field.json`, tmp);
    if (!pulled.ok) return pulled;
    try {
      const incoming = JSON.parse(fs.readFileSync(tmp, "utf8"));
      const before = library.runs.length;
      await enqueue((current) => mergeSave(current, {
        format: "grove-library",
        profiles: incoming.profiles || [],
        runs: incoming.runs || [],
        tombstones: incoming.tombstones || [],
        seeded: true,
      }));
      const added = Math.max(0, library.runs.length - before);
      note(`Pulled notes from ${device.model}.`);
      return { ok: true, message: added ? `Brought in ${added} new run${added === 1 ? "" : "s"}.` : "Phone file read. Nothing newer than what’s already here." };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "The phone file wasn’t readable." };
    }
  });
  ipcMain.handle("grove:choose-folder", async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "Choose the phone or USB folder",
      properties: ["openDirectory"],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return result.filePaths[0];
  });
  ipcMain.handle("grove:sync-folder", async (_event, folder) => {
    if (!folder || typeof folder !== "string") return { ok: false, message: "Pick a folder first." };
    const dir = path.join(folder, "Grove");
    try {
      fs.mkdirSync(dir, { recursive: true });
      const incomingPath = path.join(dir, "grove-field.json");
      if (fs.existsSync(incomingPath)) {
        const incoming = JSON.parse(fs.readFileSync(incomingPath, "utf8"));
        await enqueue((current) => mergeSave(current, {
          format: "grove-library",
          profiles: incoming.profiles || [],
          runs: incoming.runs || [],
          tombstones: incoming.tombstones || [],
          seeded: true,
        }));
      }
      fs.writeFileSync(path.join(dir, "grove-studio.json"), JSON.stringify(bundleFrom(library), null, 2));
      note(`Synced the Grove folder at ${dir}.`);
      return { ok: true, message: `Wrote trees to ${dir}. If the phone left grove-field.json there, those notes are in Runs.` };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "Could not write that folder." };
    }
  });
  ipcMain.handle("grove:export-profile", async (_event, profile) => {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: "Save tree configuration",
      defaultPath: `${slug(profile?.name)}.grove.json`,
      filters: [{ name: "Grove configuration", extensions: ["grove.json", "json", "grove"] }],
    });
    if (result.canceled || !result.filePath) return null;
    const filePath = /\.(grove|json)$/i.test(result.filePath) ? result.filePath : `${result.filePath}.grove.json`;
    const config = {
      format: "grove-config",
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      name: profile?.name || "Tree",
      profile,
    };
    fs.writeFileSync(filePath, JSON.stringify(config, null, 2));
    return filePath;
  });
  ipcMain.handle("grove:import-files", async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "Import a Grove tree or notes",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "Grove configuration", extensions: ["json", "grove"] }],
    });
    if (result.canceled) return [];
    return result.filePaths.map((file) => JSON.parse(fs.readFileSync(file, "utf8")));
  });
  ipcMain.handle("grove:copy", (_event, text) => {
    clipboard.writeText(String(text ?? ""));
    return true;
  });
}

app.setName("Grove Studio");
try {
  app.setPath("userData", path.join(app.getPath("appData"), "Grove Studio"));
} catch {
  // appData is always available before ready on Linux; ignore if a host disagrees.
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  app.whenReady().then(() => {
    app.setName("Grove Studio");
    const userData = app.getPath("userData");
    libraryFile = path.join(userData, "grove-library.json");
    cableFile = path.join(userData, "grove-cable.json");
    library = readLibrary(libraryFile);
    library.deviceName = library.deviceName || os.hostname();
    writeLibrary(libraryFile, library);
    saveCode(loadCode());
    startSyncServer("127.0.0.1");
    startFieldServer();
    registerIpc();
    createWindow();
    note("Cable is listening on this computer. Plug in the phone to sync.");
    const publishUsb = () => refreshUsb().then((payload) => {
      listenOnTether(payload.tether);
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("grove:status", payload);
    }).catch(() => {});
    polling = setInterval(publishUsb, 4000);
    publishUsb();
  });
  app.on("window-all-closed", () => {
    if (polling) clearInterval(polling);
    for (const server of servers) server.close();
    app.quit();
  });
}
