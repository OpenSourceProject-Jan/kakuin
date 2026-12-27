"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("kakuinDesktop", {
  init: () => ipcRenderer.invoke("desktop:init"),
  addWorkspace: () => ipcRenderer.invoke("workspace:add"),
  selectWorkspace: (dir) => ipcRenderer.invoke("workspace:select", dir),
  removeWorkspace: (dir) => ipcRenderer.invoke("workspace:remove", dir),
  switchView: (view) => ipcRenderer.invoke("view:switch", view),
  apiProxy: (req) => ipcRenderer.invoke("api:proxy", req),
  installVsix: (cli) => ipcRenderer.invoke("ide:install-vsix", cli),
  saveCloud: (cfg) => ipcRenderer.invoke("cloud:save", cfg),
  testCloud: (url) => ipcRenderer.invoke("cloud:test", url),
  syncGateToCloud: (tier) => ipcRenderer.invoke("cloud:sync-gate", tier),
  openExternal: (url) => ipcRenderer.invoke("shell:open-external", url),
  openPath: (dir) => ipcRenderer.invoke("shell:open-path", dir),
  onBridgeStatus: (cb) => {
    const fn = (_e, data) => cb(data);
    ipcRenderer.on("bridge:status", fn);
    return () => ipcRenderer.removeListener("bridge:status", fn);
  },
});
