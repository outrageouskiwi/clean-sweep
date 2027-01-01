const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('app', {
  windows: process.platform === 'win32',
  call: (name, ...args) => ipcRenderer.invoke('call', name, args),
  onChange: f => ipcRenderer.on('change', () => f()),
});
