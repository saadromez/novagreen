const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('novagreenDesktop', {
  platform: process.platform,
  appVersion: '1.2.4',
  isDesktop: true,
  getAppVersion: () => ipcRenderer.invoke('desktop:get-app-version'),
  getUpdateStatus: () => ipcRenderer.invoke('desktop:get-update-status'),
  windowMinimize: () => ipcRenderer.invoke('desktop:window-minimize'),
  windowToggleMaximize: () => ipcRenderer.invoke('desktop:window-toggle-maximize'),
  windowClose: () => ipcRenderer.invoke('desktop:window-close'),
  refocusWindow: () => ipcRenderer.invoke('desktop:refocus-window'),
  getConfig: () => ipcRenderer.invoke('desktop:get-config'),
  saveCloudUrl: (url) => ipcRenderer.invoke('desktop:save-cloud-url', url),
  saveSupabaseProjectUrl: (url) => ipcRenderer.invoke('desktop:save-supabase-url', url),
  getPrinters: () => ipcRenderer.invoke('desktop:get-printers'),
  printHtml: (payload) => ipcRenderer.invoke('desktop:print-html', payload),
  openExternal: (url) => ipcRenderer.invoke('desktop:open-external', url),
  checkDeltaUpdates: (payload) => ipcRenderer.invoke('desktop:check-delta-updates', payload),
  downloadDeltaUpdate: (payload) => ipcRenderer.invoke('desktop:download-delta-update', payload),
  applyAndRestart: () => ipcRenderer.invoke('desktop:apply-and-restart'),
  onUpdateStatus: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('desktop:update-status', handler);
    return () => ipcRenderer.removeListener('desktop:update-status', handler);
  },
});
