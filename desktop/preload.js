const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('muDesktop', {
  isDesktop: true,
  platform: process.platform,

  getInfo: () => ipcRenderer.invoke('mu:get-desktop-info'),
  loadRealmSave: (realm) => ipcRenderer.invoke('mu:load-realm-save', realm),
  saveRealmSave: (realm, container) => ipcRenderer.invoke('mu:save-realm-save', realm, container),
  exportSaveDialog: (realm, container) => ipcRenderer.invoke('mu:export-save-dialog', realm, container),
  openSavesFolder: () => ipcRenderer.invoke('mu:open-saves-folder'),
  toggleFullscreen: () => ipcRenderer.invoke('mu:toggle-fullscreen'),
  probeUrl: (url) => ipcRenderer.invoke('mu:probe-url', url),

  onEmbedLoadFailed: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, url) => callback(url);
    ipcRenderer.on('mu:embed-load-failed', handler);
    return () => ipcRenderer.removeListener('mu:embed-load-failed', handler);
  },

  onQuitSaveRequest: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = () => callback();
    ipcRenderer.on('mu:request-quit-save', handler);
    return () => ipcRenderer.removeListener('mu:request-quit-save', handler);
  },

  confirmQuitSave: (ok) => {
    ipcRenderer.send('mu:quit-save-done', !!ok);
  }
});
