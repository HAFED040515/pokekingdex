const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

// ---- 用户数据目录 ----
// 开发模式：项目内 .userdata。
// 打包模式：优先使用程序目录下的 data（便携模式 —— 数据跟随应用目录，复制/移动整个文件夹不丢数据）；
// 程序目录不可写（例如安装到系统受保护路径）时，回退到系统 AppData 目录。
let userCfg;
if (app.isPackaged) {
  const portableDir = path.join(path.dirname(app.getPath('exe')), 'data');
  let writable = false;
  try {
    fs.mkdirSync(portableDir, { recursive: true });
    const probe = path.join(portableDir, '.writable');
    fs.writeFileSync(probe, '1');
    fs.unlinkSync(probe);
    writable = true;
  } catch (err) { /* 只读，走 AppData 回退 */ }
  userCfg = writable
    ? { dir: portableDir, portable: true }
    : { dir: path.join(app.getPath('appData'), '宝可梦全图鉴'), portable: false };
} else {
  userCfg = { dir: path.join(__dirname, '.userdata'), portable: false };
}
app.setPath('userData', userCfg.dir);

// 便携模式首次启动：若新数据目录为空而旧 AppData 目录有历史数据，自动迁移，避免用户数据“丢失”。
if (userCfg.portable) {
  const newLocal = path.join(userCfg.dir, 'Local Storage');
  if (!fs.existsSync(newLocal)) {
    const oldDir = path.join(app.getPath('appData'), '宝可梦全图鉴');
    try {
      if (fs.existsSync(path.join(oldDir, 'Local Storage'))) {
        fs.cpSync(oldDir, userCfg.dir, { recursive: true, force: false, errorOnExist: false });
      }
    } catch (err) { /* 迁移失败不影响启动 */ }
  }
}

// 进度 / 管理数据的文件兜底：同步到 userData/pokemon-data.json。
// 与 localStorage（leveldb）双写，即使本地存储被清除，重开后仍能从文件恢复。
ipcMain.handle('dex:read-data', () => {
  try {
    const raw = fs.readFileSync(path.join(app.getPath('userData'), 'pokemon-data.json'), 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    return null;
  }
});

ipcMain.handle('dex:write-data', (event, payload) => {
  try {
    const file = path.join(app.getPath('userData'), 'pokemon-data.json');
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(payload || {}), 'utf8');
    fs.renameSync(tmp, file); // 原子替换，避免写入中断损坏文件
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
});

// 数据文件持久化：把主界面数据（含管理新增/修改）写回数据文件。
// 开发模式直接覆盖项目根目录的 pokemon-data.js（源码即最终数据）；
// 打包模式自动写入用户数据目录 userData/pokemon-data.js（可写、随应用持久保留，
// 渲染层的 localStorage 覆盖也存于 userData，两者配合保证重启后修改仍生效），
// 写入失败时回退到保存对话框由用户选择位置。
ipcMain.handle('dex:save-data-file', async (event, payload) => {
  const { fileName, content } = payload || {};
  if (!fileName || typeof content !== 'string') return { ok: false, error: '参数无效' };
  if (!app.isPackaged) {
    const target = path.join(__dirname, fileName);
    try {
      fs.writeFileSync(target, content, 'utf8');
      return { ok: true, filePath: target, mode: 'direct' };
    } catch (err) { /* 直写失败，回退到保存对话框 */ }
  } else {
    const target = path.join(app.getPath('userData'), fileName);
    try {
      fs.writeFileSync(target, content, 'utf8');
      return { ok: true, filePath: target, mode: 'userdata' };
    } catch (err) { /* 写入失败，回退到保存对话框 */ }
  }
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: '保存宝可梦数据文件',
    defaultPath: path.join(app.isPackaged ? app.getPath('documents') : __dirname, fileName),
    filters: [{ name: 'JavaScript', extensions: ['js'] }]
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  try {
    fs.writeFileSync(filePath, content, 'utf8');
    return { ok: true, filePath, mode: 'dialog' };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
});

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
      preload: path.join(__dirname, 'preload.js'),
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
