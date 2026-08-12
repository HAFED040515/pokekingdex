const { app, BrowserWindow } = require('electron');
const path = require('path');

// 将用户数据目录重定向，确保进度可持久保存。
// 打包后应用目录是只读的（app.asar 内），必须使用系统可写目录；开发时用项目内目录。
if (app.isPackaged) {
  app.setPath('userData', path.join(app.getPath('appData'), '宝可梦全图鉴'));
} else {
  app.setPath('userData', path.join(__dirname, '.userdata'));
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 820,
    minHeight: 620,
    title: '宝可梦全图鉴',
    backgroundColor: '#f7f8fc',
    icon: path.join(__dirname, 'images', 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  window.loadFile(path.join(__dirname, 'index.html'));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
