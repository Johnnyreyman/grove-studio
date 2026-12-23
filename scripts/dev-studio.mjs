import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const studio = path.join(root, "apps/studio");
const field = path.join(root, "apps/field");

function run(command, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: "inherit", env: process.env });
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(" ")} exited ${code}`));
    });
  });
}

function waitFor(url, attempts = 80) {
  return new Promise((resolve, reject) => {
    let left = attempts;
    const tick = async () => {
      try {
        const response = await fetch(url);
        if (response.ok || response.status < 500) {
          resolve();
          return;
        }
      } catch {
        // Vite is still starting.
      }
      if (--left <= 0) {
        reject(new Error(`Timed out waiting for ${url}`));
        return;
      }
      setTimeout(tick, 250);
    };
    tick();
  });
}

const fieldDist = path.join(field, "dist/index.html");
if (!fs.existsSync(fieldDist)) {
  console.log("Building Grove Field so the phone can open it over the cable…");
  await run("npm", ["run", "build", "-w", "@grove/field"], root);
}

const vite = spawn("npx", ["vite"], {
  cwd: studio,
  stdio: "inherit",
  env: process.env,
});

let electron;
const stop = () => {
  if (electron && !electron.killed) electron.kill("SIGTERM");
  if (!vite.killed) vite.kill("SIGTERM");
};
process.on("SIGINT", () => {
  stop();
  process.exit(0);
});
process.on("SIGTERM", () => {
  stop();
  process.exit(0);
});

try {
  await waitFor("http://127.0.0.1:5173");
} catch (error) {
  stop();
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

electron = spawn("npx", ["electron", "."], {
  cwd: studio,
  stdio: "inherit",
  env: { ...process.env, GROVE_DEV: "1" },
});

electron.on("exit", (code) => {
  if (!vite.killed) vite.kill("SIGTERM");
  process.exit(code ?? 0);
});
vite.on("exit", (code) => {
  if (electron && !electron.killed) electron.kill("SIGTERM");
  if (code) process.exit(code);
});
