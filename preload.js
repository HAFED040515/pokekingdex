// 通过 contextBridge 向渲染进程暴露安全的写文件接口（仅限数据文件持久化）。
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dexAPI', {
  saveDataFile(payload) {
    return ipcRenderer.invoke('dex:save-data-file', payload);
  },
  readData() {
    return ipcRenderer.invoke('dex:read-data');
  },
  writeData(payload) {
    return ipcRenderer.invoke('dex:write-data', payload);
  }
});