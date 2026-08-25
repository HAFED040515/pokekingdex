// 通过 contextBridge 向渲染进程暴露安全接口：
//  - dexAPI：图鉴数据持久化（沿用原项目）
//  - kingAPI：天王策略邀请码在线更新与缓存读写（主进程抓取，渲染层做进度监听）
//  - kbAPI：宝可梦知识库（52poke-kb 移植：问答/检索/图谱/文档）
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

contextBridge.exposeInMainWorld('kingAPI', {
  // 读取缓存（含完整 kings 数据）
  readCache() {
    return ipcRenderer.invoke('king:read-cache');
  },
  // 读取元信息（邀请码 / 更新时间 / 指纹，不含大数据）
  status() {
    return ipcRenderer.invoke('king:status');
  },
  // 提交邀请码并开始在线更新（后台执行，进度经 onProgress 回调推送）
  update(invite) {
    return ipcRenderer.invoke('king:update', invite);
  },
  cancel() {
    return ipcRenderer.invoke('king:cancel');
  },
  onProgress(callback) {
    const listener = (_event, payload) => callback && callback(payload);
    ipcRenderer.on('king:progress', listener);
    return () => ipcRenderer.removeListener('king:progress', listener);
  },
  onDone(callback) {
    const listener = (_event, payload) => callback && callback(payload);
    ipcRenderer.on('king:done', listener);
    return () => ipcRenderer.removeListener('king:done', listener);
  }
});

// 知识库 API（52poke-kb 移植）
contextBridge.exposeInMainWorld('kbAPI', {
  qa(q) { return ipcRenderer.invoke('kb:qa', q); },
  search(q, topK) { return ipcRenderer.invoke('kb:search', q, topK); },
  extSearch(q, limit) { return ipcRenderer.invoke('kb:ext-search', q, limit); },
  stats() { return ipcRenderer.invoke('kb:stats'); },
  graph() { return ipcRenderer.invoke('kb:graph'); },
  saveGraph(graph) { return ipcRenderer.invoke('kb:save-graph', graph); },
  doc(uid) { return ipcRenderer.invoke('kb:doc', uid); },
  typeView(name) { return ipcRenderer.invoke('kb:typeview', name); },
  fetchGuide(url) { return ipcRenderer.invoke('kb:fetch-guide', url); },
  openExternal(url) { return ipcRenderer.invoke('kb:open-external', url); }
});

// 项目文档 API（左侧「文档」菜单：README / 架构文档）
contextBridge.exposeInMainWorld('docAPI', {
  readDoc(name) { return ipcRenderer.invoke('app:read-doc', name); }
});