import { emptyLibrary, libraryFileName } from "@grove/core";
import type { Library, Profile } from "@grove/core";
import type { GroveBridge, UsbStatus } from "./vite-env";

const KEY = "grove.studio.library";

export function isDesktop(): boolean {
  return typeof window !== "undefined" && !!window.grove;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "true");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

function download(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function pickJsonFiles(): Promise<unknown[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.multiple = true;
    input.onchange = async () => {
      const files = [...(input.files ?? [])];
      const parsed: unknown[] = [];
      for (const file of files) parsed.push(JSON.parse(await file.text()));
      resolve(parsed);
    };
    input.click();
  });
}

function browserBridge(): GroveBridge {
  return {
    async load() {
      const raw = localStorage.getItem(KEY);
      if (!raw) return emptyLibrary("This browser");
      try {
        return JSON.parse(raw) as Library;
      } catch {
        return emptyLibrary("This browser");
      }
    },
    async save(library) {
      localStorage.setItem(KEY, JSON.stringify(library));
      return library;
    },
    onLibrary() {
      return () => {};
    },
    async status() {
      const status: UsbStatus = {
        code: "",
        fieldReady: false,
        fieldUrl: "http://127.0.0.1:5174/",
        syncUrl: "",
        hostname: "browser",
        lastField: null,
        log: [{ at: new Date().toISOString(), message: "USB sync is part of the Grove Studio window, not a browser tab." }],
        devices: [],
        mounts: [],
        tether: [],
        adbPath: null,
      };
      return status;
    },
    onStatus() {
      return () => {};
    },
    async newCode() {
      return "";
    },
    async openPhone() {
      return { ok: false, message: "Open the Grove Studio app to reach a phone over USB." };
    },
    async pushPhone() {
      return { ok: false, message: "Open the Grove Studio app to reach a phone over USB." };
    },
    async pullPhone() {
      return { ok: false, message: "Open the Grove Studio app to reach a phone over USB." };
    },
    async chooseFolder() {
      return null;
    },
    async syncFolder() {
      return { ok: false, message: "Folder sync needs the Grove Studio app." };
    },
    async exportProfile(profile: Profile) {
      download(libraryFileName(profile.name), profile);
      return profile.name;
    },
    importFiles: pickJsonFiles,
    copyText,
  };
}

export function bridge(): GroveBridge {
  return window.grove ?? browserBridge();
}

export async function copyNotes(text: string): Promise<boolean> {
  if (window.grove) return window.grove.copyText(text);
  return copyText(text);
}
