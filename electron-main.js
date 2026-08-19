const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');

const APP_NAME = '宝可梦天王图鉴';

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
    : { dir: path.join(app.getPath('appData'), APP_NAME), portable: false };
} else {
  userCfg = { dir: path.join(__dirname, '.userdata'), portable: false };
}
app.setPath('userData', userCfg.dir);

// 便携模式首次启动：若新数据目录为空而旧 AppData 目录有历史数据，自动迁移，避免用户数据“丢失”。
if (userCfg.portable) {
  const newLocal = path.join(userCfg.dir, 'Local Storage');
  if (!fs.existsSync(newLocal)) {
    const oldDir = path.join(app.getPath('appData'), APP_NAME);
    try {
      if (fs.existsSync(path.join(oldDir, 'Local Storage'))) {
        fs.cpSync(oldDir, userCfg.dir, { recursive: true, force: false, errorOnExist: false });
      }
    } catch (err) { /* 迁移失败不影响启动 */ }
  }
}

// ---- 从旧版应用自动迁移用户数据 ----
// 旧版「宝可梦全图鉴」AppData 目录名与新版不同，首次启动时自动导入已捕获数据与管理数据，
// 避免用户安装/解压新版后进度"归零"。
(function migrateLegacyData() {
  const targetFile = path.join(userCfg.dir, 'pokemon-data.json');
  if (fs.existsSync(targetFile)) return; // 已有新版数据，不覆盖
  fs.mkdirSync(userCfg.dir, { recursive: true });

  // 候选旧数据源（按优先级）
  const candidates = [];

  // 1) 旧版 AppData 目录（安装版）
  candidates.push(path.join(app.getPath('appData'), '宝可梦全图鉴', 'pokemon-data.json'));

  // 2) 旧版便携版 data 目录（从 exe 所在目录逐级向上查找）
  const exeDir = path.dirname(app.getPath('exe'));
  for (const up of ['.', '..', path.join('..', '..'), path.join('..', '..', '..'), path.join('..', '..', '..', '..'), path.join('..', '..', '..', '..', '..')]) {
    const base = path.resolve(exeDir, up);
    candidates.push(
      path.join(base, 'data', 'pokemon-data.json'),
      path.join(base, 'PokemonDex', 'dist', 'win-unpacked', 'data', 'pokemon-data.json')
    );
  }

  // 3) 常见用户目录（桌面、文档、下载、用户主目录）
  const homeDir = app.getPath('home');
  for (const dir of [app.getPath('desktop'), app.getPath('documents'), app.getPath('downloads'), homeDir]) {
    if (!dir) continue;
    candidates.push(
      path.join(dir, 'HAFED', 'PokemonDex', 'dist', 'win-unpacked', 'data', 'pokemon-data.json'),
      path.join(dir, 'PokemonDex', 'dist', 'win-unpacked', 'data', 'pokemon-data.json'),
      path.join(dir, 'PokemonDex', 'data', 'pokemon-data.json')
    );
  }

  for (const src of candidates) {
    try {
      if (fs.existsSync(src)) {
        const raw = fs.readFileSync(src, 'utf8');
        const obj = JSON.parse(raw);
        if (obj && (Array.isArray(obj.caught) || obj.overrides)) {
          fs.writeFileSync(targetFile, JSON.stringify(obj), 'utf8');
          // 同时迁移旧版 Local Storage
          const srcBase = path.dirname(src);
          const srcLS = path.join(srcBase, 'Local Storage');
          const dstLS = path.join(userCfg.dir, 'Local Storage');
          if (fs.existsSync(srcLS) && !fs.existsSync(dstLS)) {
            try { fs.cpSync(srcLS, dstLS, { recursive: true, force: false, errorOnExist: false }); } catch (e) { /* ignore */ }
          }
          return;
        }
      }
    } catch (err) { /* 单个候选失败继续下一个 */ }
  }
})();

// ---- 图鉴（PokéDex）数据持久化（沿用原项目能力）----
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

// ================= 天王策略：邀请码在线更新 + 缓存 =================
// 在线更新流程与 Python 版 fetcher 一致：
//   主账号登录 → bindCode(邀请码) → 逐个天王抓阵容(lineupMatch)与精灵策略(findRouter)
//   → 内容指纹 → 写入 userData/king-cache.json（原子替换），并向前端推送进度事件。
const KING_API = 'http://backend.pokeking.icu';
const KING_HEADERS = {
  'User-Agent': 'Mozilla/5.0 Chrome/120.0',
  Origin: 'http://www.pokeking.icu',
  Referer: 'http://www.pokeking.icu/king/new/area'
};
const MASTER_ACCOUNT = process.env.POKEKING_USER || 'HAFED';
const MASTER_PASSWORD = process.env.POKEKING_PASS || 'clearlove777';
const ACCOUNT_RE = /^[A-Za-z0-9_-]{1,64}$/;
const CACHE_FILE = () => path.join(app.getPath('userData'), 'king-cache.json');

function npcsPath() {
  return path.join(__dirname, 'king-npcs.json');
}
function imgMapPath() {
  return path.join(__dirname, 'king-img-map.json');
}

let running = null; // { invite, cancelRequested }

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 通用 HTTP 请求（带重试与超时；失败抛错）
function request(method, url, { json, cookie, timeout = 20000, retries = 4 } = {}) {
  return new Promise((resolve, reject) => {
    const attempt = (left) => {
      const u = new URL(url);
      const req = http.request({
        host: u.hostname,
        port: u.port || 80,
        path: u.pathname + u.search,
        method,
        headers: { ...KING_HEADERS }
      }, (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { data += c; });
        res.on('end', () => resolve({ status: res.statusCode, body: data, headers: res.headers }));
      });
      req.setTimeout(timeout, () => req.destroy(new Error('请求超时')));
      req.on('error', (err) => {
        if (left > 0) { setTimeout(() => attempt(left - 1), 1200 + (retries - left) * 500); }
        else reject(err);
      });
      if (cookie) req.setHeader('Cookie', cookie);
      if (json !== undefined) {
        req.setHeader('Content-Type', 'application/json');
        req.write(JSON.stringify(json));
      }
      req.end();
    };
    attempt(retries);
  });
}

async function httpJson(method, url, opts) {
  const res = await request(method, url, opts);
  let body = {};
  try { body = res.body ? JSON.parse(res.body) : {}; } catch (err) { body = {}; }
  return { status: res.status, body, headers: res.headers };
}

function webToken(res) {
  const sc = res.headers['set-cookie'] || [];
  const arr = Array.isArray(sc) ? sc : [sc];
  for (const line of arr) {
    const m = String(line).match(/web-token=([^;]+)/);
    if (m) return m[1];
  }
  return null;
}

// 从响应错误信息中提取可读提示
function errText(res) {
  try {
    const b = res.body || {};
    if (b.error) return b.error;
    if (b.result && b.result.msg) return b.result.msg;
    if (b.success === false && typeof b.result === 'string') return b.result;
  } catch (err) { /* ignore */ }
  return '';
}

function fingerprint(kings) {
  return crypto.createHash('sha256').update(JSON.stringify(kings, null, 0), 'utf8').digest('hex').slice(0, 16);
}

function readCache() {
  try {
    const raw = fs.readFileSync(CACHE_FILE(), 'utf8');
    const obj = JSON.parse(raw);
    return obj && Array.isArray(obj.kings) ? obj : null;
  } catch (err) {
    return null;
  }
}

function writeCacheAtomic(obj) {
  const file = CACHE_FILE();
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8');
  fs.renameSync(tmp, file);
}

function readMetaOnly() {
  const c = readCache();
  if (!c) return null;
  return { invite: c.invite, fingerprint: c.fingerprint, updated: c.updated, lastCheck: c.lastCheck, source: c.source };
}

function push(event, payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(event, payload);
  }
}

// 加载天王清单（内置 king-npcs.json，排除“其他”地区）
function loadNpcs() {
  try {
    const list = JSON.parse(fs.readFileSync(npcsPath(), 'utf8'));
    return (list || []).filter((n) => n.areaCode && n.areaCode !== 'OTHER');
  } catch (err) {
    return [];
  }
}

function loadImgMap() {
  try {
    return JSON.parse(fs.readFileSync(imgMapPath(), 'utf8'));
  } catch (err) {
    return {};
  }
}

// 单天王抓取：阵容 + 每只精灵策略
async function fetchKing(npc, cookie, imgMap) {
  const lineRes = await httpJson('POST', `${KING_API}/api/player/lineupMatch`, {
    cookie,
    json: { npcId: npc.id, playerList: [] }
  });
  const result = lineRes.body && lineRes.body.result;
  const monsterList = (result && result.monsterList) || [];
  const lineupList = (result && result.lineupList) || [];

  const simplifyTeam = (t) => ({
    idx: t && t.idx,
    players: ((t && t.playerList) || []).filter((p) => p && typeof p === 'object').map((p) => ({
      name: p.name,
      characteristicSet: p.characteristicSet || [],
      propSet: p.propSet || [],
      skillSet: p.skillSet || []
    }))
  });

  const monsters = [];
  for (const m of monsterList) {
    const mid = m && m.id;
    if (!mid) continue;
    let router = {};
    try {
      const r = await httpJson('GET', `${KING_API}/api/monsterRouter/findRouter?npcId=${encodeURIComponent(npc.id)}&monsterId=${encodeURIComponent(mid)}`, { cookie });
      router = (r.body && r.body.result) || {};
    } catch (err) { router = {}; }
    const label = m.name || router.label || '';
    monsters.push({
      monsterId: mid,
      label,
      hasStrategy: !!(router.operate || (router.children && router.children.length) || router.attention),
      info: {
        characteristicSet: m.characteristicSet || [],
        propSet: m.propSet || [],
        skillSet: m.skillSet || [],
        lineupSet: m.lineupSet || []
      },
      strategy: router,
      img: imgMap[label] || ''
    });
    await sleep(220); // 控制请求频率
  }

  return {
    id: npc.id,
    name: npc.name,
    areaCode: npc.areaCode,
    areaName: npc.areaName,
    lineups: lineupList.map(simplifyTeam).filter((t) => t && t.players && t.players.length),
    monsters
  };
}

// 全量抓取：主账号登录 → 绑定邀请码 → 逐天王抓取 → 指纹 → 缓存
async function updateKingCache(invite, force, win) {
  await sleep(50);
  try {
    const npcs = loadNpcs();
    if (!npcs.length) throw new Error('内置天王清单缺失');
    const imgMap = loadImgMap();

    push('king:progress', { invite, phase: 'login', text: '正在登录…' });
    const login = await httpJson('GET', `${KING_API}/api/user/login?username=${encodeURIComponent(MASTER_ACCOUNT)}&password=${encodeURIComponent(MASTER_PASSWORD)}`, {});
    const token = webToken(login);
    if (!token) {
      const msg = errText(login) || '登录被拒绝（主账号/密码错误？）';
      throw new Error(msg);
    }
    const cookie = `web-token=${token}`;

    push('king:progress', { invite, phase: 'bind', text: '正在绑定邀请码…' });
    const bind = await httpJson('GET', `${KING_API}/api/user/bindCode?code=${encodeURIComponent(invite)}`, { cookie });
    if (!(bind.body || {}).success) {
      throw new Error(errText(bind) || '邀请码绑定失败');
    }
    await sleep(300);

    const kings = [];
    let i = 0;
    for (const npc of npcs) {
      if (running && running.cancelRequested) { push('king:progress', { invite, phase: 'cancel', text: '已取消' }); return { ok: true, canceled: true }; }
      i++;
      push('king:progress', { invite, phase: 'king', index: i, total: npcs.length, name: npc.name, text: `正在抓取 ${npc.name}（${i}/${npcs.length}）…` });
      try {
        const k = await fetchKing(npc, cookie, imgMap);
        kings.push(k);
      } catch (err) {
        // 单个天王失败不中断整体，跳过并记录
        if (kings.length === 0 && i === npcs.length) throw err;
        push('king:progress', { invite, phase: 'king-error', text: `${npc.name} 抓取失败：${String(err).slice(0, 80)}（已跳过）` });
      }
      await sleep(320);
    }

    const fp = fingerprint(kings);
    if (!force) {
      const cached = readCache();
      if (cached && cached.fingerprint === fp) {
        cached.lastCheck = nowStr();
        writeCacheAtomic(cached);
        push('king:done', { ok: true, changed: false });
        return { ok: true, changed: false };
      }
    }

    const saved = { invite, fingerprint: fp, updated: nowStr(), lastCheck: nowStr(), source: 'online', kings };
    writeCacheAtomic(saved);
    push('king:done', { ok: true, changed: true });
    return { ok: true, changed: true, count: kings.length };
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    push('king:done', { ok: false, error: msg.slice(0, 200) });
    return { ok: false, error: msg.slice(0, 200) };
  } finally {
    if (running && running.invite === invite) { running.cancelRequested = false; running = null; }
  }
}

function nowStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// ---- 天王策略 IPC ----
ipcMain.handle('king:read-cache', () => readCache());
ipcMain.handle('king:status', () => readMetaOnly());
ipcMain.handle('king:update', async (event, inviteRaw) => {
  const invite = String(inviteRaw || '').trim();
  if (!ACCOUNT_RE.test(invite)) return { ok: false, error: '请输入有效邀请码' };
  if (running) return { ok: false, error: '已有更新任务进行中' };
  running = { invite, cancelRequested: false };
  const win = BrowserWindow.fromWebContents(event.sender);
  updateKingCache(invite, true, win); // 不 await，后台执行，进度通过事件推送
  return { ok: true };
});
ipcMain.handle('king:cancel', () => {
  if (running) running.cancelRequested = true;
  return { ok: true };
});

// ---- 窗口 ----
function createWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 820,
    minHeight: 620,
    title: APP_NAME,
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