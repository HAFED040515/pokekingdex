const { app, BrowserWindow, ipcMain, dialog, shell, protocol } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const { fileURLToPath } = require('url');

const APP_NAME = '宝可梦天王图鉴';

// 禁用硬件加速：避免 GPU 进程读写 NVIDIA DXCache / 系统色彩配置被终端沙箱拦截导致崩溃，改用软件渲染更稳定
app.disableHardwareAcceleration();
// 开发模式固定开启远程调试端口（独立于命令行传参，便于本地验证界面）
if (!app.isPackaged) app.commandLine.appendSwitch('remote-debugging-port', '9333');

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

// 知识库图谱治理：开发模式直接写回项目 kb/graph.json；打包模式（asar 只读）写回用户数据目录
// （便携 data 目录），kb.js 读取图谱时优先使用该覆盖文件，保证治理结果在重启后仍然生效。
global.__KB_DATA_DIR__ = userCfg.dir;
global.__IS_PACKAGED__ = app.isPackaged;

// 可选 DeepSeek 密钥：环境变量优先；其次读取用户数据目录下 kb-config.json（该目录不入库，密钥不泄露）。
// 文件格式: { "deepseek_api_key": "sk-xxxx" }，由用户自行放置/修改。
if (!process.env.DEEPSEEK_API_KEY) {
  try {
    const cfgFile = path.join(userCfg.dir, 'kb-config.json');
    if (fs.existsSync(cfgFile)) {
      const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
      if (cfg && cfg.deepseek_api_key) process.env.DEEPSEEK_API_KEY = String(cfg.deepseek_api_key);
    }
  } catch (err) { /* 配置缺失/损坏都不影响启动 */ }
}

const kb = require('./kb.js'); // 宝可梦知识库检索模块(52poke-kb 移植)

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

  // 1) 系统备份目录（AppData\宝可梦天王图鉴）：由「数据继承」机制双写维护，是最新最全的数据源
  candidates.push(path.join(app.getPath('appData'), APP_NAME, 'pokemon-data.json'));

  // 2) 旧版 AppData 目录（旧「宝可梦全图鉴」安装版）
  candidates.push(path.join(app.getPath('appData'), '宝可梦全图鉴', 'pokemon-data.json'));

  // 3) 旧版便携版 data 目录（从 exe 所在目录逐级向上查找）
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

// ---- 图鉴数据持久化：多源聚合读取 + 双写备份 ----
// 数据「继承」机制：数据可能分散在多个位置（当前数据目录 / AppData 系统备份 / 旧版 AppData 目录）。
//   读取时对全部候选做合并（caught 取并集、overrides 叠加覆盖），任一次写入都不会因换安装目录、
//   重装、升级、解压新版本而「归零」；
//   写入时同时写当前数据目录与 AppData 系统备份，系统备份不随应用卸载/删除而丢失。
const DATA_SYS_BACKUP_DIR = () => path.join(app.getPath('appData'), APP_NAME);

function readDataFile(dir) {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(dir, 'pokemon-data.json'), 'utf8'));
    return d && typeof d === 'object' ? d : null;
  } catch (err) { return null; }
}

// 数据候选源（按优先级：当前 > 系统备份 > 旧版）
function dataCandidates() {
  const seen = new Set();
  const candidates = [
    { dir: app.getPath('userData'), label: '当前数据' },
    { dir: DATA_SYS_BACKUP_DIR(), label: '系统备份' },
    { dir: path.join(app.getPath('appData'), '宝可梦全图鉴'), label: '旧版数据' }
  ];
  return candidates.filter((c) => (seen.has(c.dir) ? false : (seen.add(c.dir), true)));
}

// 聚合：caught 并集、overrides 覆盖合并（后源优先），返回合并后的完整数据
function mergeDataSources() {
  const merged = { caught: [], overrides: {} };
  for (const c of dataCandidates()) {
    const d = readDataFile(c.dir);
    if (!d) continue;
    const before = merged.caught.length;
    merged.caught = [...new Set([...merged.caught, ...(d.caught || [])])];
    Object.assign(merged.overrides, d.overrides || {});
    if (merged.caught.length > before) console.log('[数据继承] 来自「' + c.label + '」：' + (d.caught || []).length + ' 只捕获');
  }
  return merged;
}

ipcMain.handle('dex:read-data', () => {
  const merged = mergeDataSources();
  // 若从系统/旧版备份合并出比当前目录更多的数据，回写当前数据目录，
  // 保证便携模式整个文件夹复制/迁移时携带的是完整数据。
  try {
    const cur = readDataFile(app.getPath('userData'));
    if (cur && merged.caught.length > (cur.caught || []).length) {
      const file = path.join(app.getPath('userData'), 'pokemon-data.json');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(merged), 'utf8');
      fs.renameSync(file + '.tmp', file);
      console.log('[数据继承] 已回写完整数据到当前目录：' + merged.caught.length + ' 只');
    }
  } catch (err) { /* 回写失败仅影响提效，不影响读取 */ }
  return merged;
});

ipcMain.handle('dex:write-data', (event, payload) => {
  const json = JSON.stringify(payload || {}, 'utf8');
  const primary = path.join(app.getPath('userData'), 'pokemon-data.json');
  try {
    fs.mkdirSync(path.dirname(primary), { recursive: true });
    const tmp = primary + '.tmp';
    fs.writeFileSync(tmp, json, 'utf8');
    fs.renameSync(tmp, primary); // 原子替换，避免写入中断损坏文件
  } catch (err) {
    return { ok: false, error: String(err) };
  }
  // 同步写 AppData 系统备份：卸载 / 重装 / 换安装目录后仍可通过它恢复数据
  try {
    const backupDir = DATA_SYS_BACKUP_DIR();
    const backup = path.join(backupDir, 'pokemon-data.json');
    fs.mkdirSync(backupDir, { recursive: true });
    const tmp = backup + '.tmp';
    fs.writeFileSync(tmp, json, 'utf8');
    fs.renameSync(tmp, backup);
  } catch (err) { /* 备份失败不影响主数据写入 */ }
  return { ok: true };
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
        // 响应流中途断开/被销毁时同样走重试，避免 unhandled 'error' 导致主进程崩溃或 promise 永久 pending
        res.on('error', (err) => {
          res.destroy();
          if (left > 0) { setTimeout(() => attempt(left - 1), 1200 + (retries - left) * 500); }
          else reject(err);
        });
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

// 惰性缓存：同一文件 mtime 未变时复用上次解析结果，避免频繁读盘+JSON.parse。
let _cacheMem = null, _cacheMemPath = '', _cacheMemMtime = 0;
function readCache() {
  const candidates = [CACHE_FILE(), path.join(DATA_SYS_BACKUP_DIR(), 'king-cache.json')];
  for (const file of candidates) {
    try {
      const st = fs.statSync(file);
      if (_cacheMem && _cacheMemPath === file && _cacheMemMtime === st.mtimeMs) return _cacheMem;
      const obj = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (obj && Array.isArray(obj.kings)) {
        _cacheMem = obj; _cacheMemPath = file; _cacheMemMtime = st.mtimeMs;
        return obj;
      }
    } catch (err) { /* 该位置无缓存，尝试下一候选 */ }
  }
  _cacheMem = null;
  return null;
}

function writeCacheAtomic(obj) {
  // 写当前数据目录 + 系统备份（与图鉴数据保持同一「继承」策略）
  for (const file of [CACHE_FILE(), path.join(DATA_SYS_BACKUP_DIR(), 'king-cache.json')]) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8');
      fs.renameSync(tmp, file);
    } catch (err) { /* 单点写失败不影响其他落点 */ }
  }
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

// ---- 知识库 IPC（52poke-kb 移植）----
ipcMain.handle('kb:qa', async (event, q) => {
  const qs = String(q || '').trim();
  const t0 = Date.now();
  try {
    const r = await kb.qa(qs);
    console.log('[KBQA] ' + qs.slice(0, 20) + ' OK ' + ((Date.now() - t0) / 1000).toFixed(1) + 's src=' + (r.sources || []).length);
    return r;
  } catch (e) {
    console.log('[KBQA] ' + qs.slice(0, 20) + ' ERR ' + String(e).slice(0, 100));
    throw e;
  }
});
ipcMain.handle('kb:search', (event, q, topK) => kb.search(String(q || '').trim(), topK || 8));
ipcMain.handle('kb:ext-search', (event, q, limit) => kb.extSearch(String(q || '').trim(), limit || 5));
ipcMain.handle('kb:stats', () => kb.stats());
ipcMain.handle('kb:graph', () => kb.loadGraphAsync());
ipcMain.handle('kb:save-graph', (event, graph) => kb.saveGraph(graph));
ipcMain.handle('kb:doc', (event, uid) => kb.docPage(String(uid || '')));
ipcMain.handle('kb:typeview', (event, name) => kb.typeView(String(name || '')));
ipcMain.handle('kb:open-external', (event, url) => {
  const u = String(url || '');
  if (/^https?:\/\//.test(u)) shell.openExternal(u);
});

// ---- 项目文档（README / 架构文档）：供左侧「文档」菜单读取渲染 ----
ipcMain.handle('app:read-doc', (event, name) => {
  const map = {
    readme: { file: 'README.md', title: '项目说明（README）' },
    arch: { file: 'docs/知识图谱引擎.md', title: '知识图谱引擎' },
    arch2: { file: 'docs/ARCHITECTURE.md', title: '系统架构' },
    dev: { file: 'docs/DEVELOPMENT.md', title: '开发指南' },
    data: { file: 'docs/DATA-MODEL.md', title: '数据模型' }
  };
  const m = map[String(name || '')] || map.readme;
  try {
    const md = fs.readFileSync(path.join(__dirname, m.file), 'utf8');
    return { ok: true, title: m.title, md };
  } catch (err) {
    return { ok: false, title: m.title, error: String(err) };
  }
});

// ================= 五地区攻略：应用内爬取展示 =================
// 抓取逻辑独立在 guide-fetch.js：全楼层（含评论）+ 分页 + 图片本地缓存，
// 见该文件顶部注释。下面仅保留 IPC 入口。
const { fetchGuidePayload } = require('./guide-fetch');

ipcMain.handle('kb:fetch-guide', (event, url, force) => fetchGuidePayload(url, force));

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
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  window.loadFile(path.join(__dirname, 'index.html'));
}

// 打包后 kb/raw、kb/img 经 extraResources 置于 resources/（asar 外）。
// 渲染进程仍用相对 app.asar 的 kb/img/… URL 请求图片：此处把 app.asar 下不存在的 kb 资源桥接到 resources 目录。
// 直接用 fs 读取并构造 Response，避免 net.fetch 重新进入 file 协议处理导致主文档加载挂起。
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg'
};
function bridgeKbResources() {
  try {
    protocol.handle('file', async (req) => {
      try {
        let real = fileURLToPath(req.url); // 如 C:\...\app.asar\kb\img\pokemon\xxx.png
        if (!fs.existsSync(real)) {
          // asar 内不存在（kb 已外置）→ 桥接到 resources/ 下的同名相对路径
          const i = real.indexOf('app.asar');
          if (i >= 0) {
            const rel = real.slice(i + 'app.asar'.length).replace(/^[\\/]+/, '');
            const alt = path.join(process.resourcesPath, rel);
            if (fs.existsSync(alt)) real = alt;
          }
        }
        if (fs.existsSync(real) && fs.statSync(real).isFile()) {
          const ctype = MIME_TYPES[path.extname(real).toLowerCase()] || 'application/octet-stream';
          return new Response(fs.readFileSync(real), { headers: { 'content-type': ctype } });
        }
        return new Response('404 Not Found: ' + req.url, { status: 404 });
      } catch (err) {
        return new Response('500 ' + String(err), { status: 500 });
      }
    });
  } catch (e) { /* 个别环境下协议不可拦截时忽略：图片仅降级为不显示 */ }
}

app.whenReady().then(() => {
  bridgeKbResources();
  createWindow();
  // 首屏渲染完成后再后台预热大索引（kb-index 约 49.8MB、图谱约 49MB），
  // 避免启动早期同步解析阻塞窗口显示；预热后首次问答/图谱请求即可立即取用
  setTimeout(() => {
    kb.loadKbAsync().catch(() => { /* 加载失败时问答降级为无索引模式 */ });
    kb.loadGraphAsync().catch(() => { /* 加载失败时问答降级为无图谱模式 */ });
  }, 600);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});