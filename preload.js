const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('app', {
  call: (name, ...args) => ipcRenderer.invoke('call', name, args),
  onChange: f => ipcRenderer.on('change', () => f()),
});
