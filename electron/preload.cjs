
// eslint-disable-next-line
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('Dex', {
  listDisplays: () => ipcRenderer.invoke('dex:listDisplays'),
  startExternal: (opt) => ipcRenderer.invoke('dex:startExternal', opt), // { displayId?: number }
  stopExternal: () => ipcRenderer.invoke('dex:stopExternal'),
});
