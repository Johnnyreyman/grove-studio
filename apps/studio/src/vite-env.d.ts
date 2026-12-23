/// <reference types="vite/client" />

import type { Library, Profile } from "@grove/core";

export interface UsbStatus {
  code: string;
  fieldReady: boolean;
  fieldUrl: string;
  syncUrl: string;
  hostname: string;
  lastField: { name: string; at: string } | null;
  log: { at: string; message: string }[];
  adbPath?: string | null;
  devices?: { serial: string; state: string; model: string; reversed?: boolean; reverseError?: string }[];
  mounts?: { path: string; label: string; kind: string }[];
  tether?: { name: string; address: string; driver: string }[];
}

export interface ActionResult {
  ok: boolean;
  message: string;
}

export interface GroveBridge {
  load: () => Promise<Library>;
  save: (library: Library) => Promise<Library>;
  onLibrary: (callback: (library: Library) => void) => () => void;
  status: () => Promise<UsbStatus>;
  onStatus: (callback: (status: UsbStatus) => void) => () => void;
  newCode: () => Promise<string>;
  openPhone: (serial?: string) => Promise<ActionResult>;
  pushPhone: (serial?: string) => Promise<ActionResult>;
  pullPhone: (serial?: string) => Promise<ActionResult>;
  chooseFolder: () => Promise<string | null>;
  syncFolder: (folder: string) => Promise<ActionResult>;
  exportProfile: (profile: Profile) => Promise<string | null>;
  importFiles: () => Promise<unknown[]>;
  copyText: (text: string) => Promise<boolean>;
}

declare global {
  interface Window {
    grove?: GroveBridge;
  }
}

export {};
