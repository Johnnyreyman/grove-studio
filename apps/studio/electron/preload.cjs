const { contextBridge, ipcRenderer } = require("electron");

function listen(channel, callback) {
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld("grove", {
  load: () => ipcRenderer.invoke("grove:load"),
  save: (library) => ipcRenderer.invoke("grove:save", library),
  onLibrary: (callback) => listen("grove:library", callback),
  status: () => ipcRenderer.invoke("grove:status"),
  onStatus: (callback) => listen("grove:status", callback),
  newCode: () => ipcRenderer.invoke("grove:new-code"),
  openPhone: (serial) => ipcRenderer.invoke("grove:open-phone", serial),
  pushPhone: (serial) => ipcRenderer.invoke("grove:push-phone", serial),
  pullPhone: (serial) => ipcRenderer.invoke("grove:pull-phone", serial),
  chooseFolder: () => ipcRenderer.invoke("grove:choose-folder"),
  syncFolder: (folder) => ipcRenderer.invoke("grove:sync-folder", folder),
  exportProfile: (profile) => ipcRenderer.invoke("grove:export-profile", profile),
  importFiles: () => ipcRenderer.invoke("grove:import-files"),
  copyText: (text) => ipcRenderer.invoke("grove:copy", text),
});
