// sync-kb.js - 宝可梦知识库索引一键同步（重建 → 导出 → 同步桌面端 kb/）
// 用法:
//   node scripts/sync-kb.js           完整流程: python kb.py --rebuild → export → 同步 raw/aliases/graph/img_map
//   node scripts/sync-kb.js --skip-rebuild  跳过 jieba 重建（用现有 data/kb_index.pkl 直接导出+同步，秒级）
// 前置: 本机需有 python3 且已安装 jieba（重建索引时用到）；纯同步无需 jieba。
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const KB_DESK = path.join(ROOT, 'kb');
const KB_PY = path.join(ROOT, '..', 'python', '52poke-kb'); // 与 pokekingdex 同级
const RAW_SRC = path.join(KB_PY, 'kb');
const RAW_DST = path.join(KB_DESK, 'raw');

function fail(msg) { console.error('[sync-kb] ✗ ' + msg); process.exit(1); }
function info(msg) { console.log('[sync-kb] ' + msg); }

if (!fs.existsSync(RAW_SRC)) fail('未找到 python 知识库目录: ' + RAW_SRC);

// 1) 重建索引（可由 --skip-rebuild 跳过）
const skip = process.argv.includes('--skip-rebuild');
if (skip) {
  info('跳过重建（--skip-rebuild），直接使用现有 data/kb_index.pkl');
} else {
  info('步骤[1/3] jieba 重建索引 (python kb.py --rebuild) …');
  const r = spawnSync('python', ['kb.py', '--rebuild'], { cwd: KB_PY, stdio: 'inherit' });
  if (r.error) fail('无法执行 python: ' + r.error.message + '（请确认 PATH 中有 python3）');
  if (r.status !== 0) fail('kb.py --rebuild 失败 (exit ' + r.status + ')');
}

// 2) 导出 kb-index.json 到桌面端
info('步骤[2/3] 导出 kb-index.json …');
{
  const r = spawnSync('python', ['export_kb_json.py'], { cwd: KB_PY, stdio: 'inherit' });
  if (r.error) fail('无法执行 python: ' + r.error.message);
  if (r.status !== 0) fail('export_kb_json.py 失败 (exit ' + r.status + ')');
}

// 3) 同步 raw 源文件与 aliases/graph/img_map
info('步骤[3/3] 同步 kb 数据到桌面端 …');
const srcFiles = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else srcFiles.push(p);
  }
})(RAW_SRC);
let rawN = 0;
for (const p of srcFiles) {
  const rel = path.relative(RAW_SRC, p);
  const dst = path.join(RAW_DST, rel);
  if (!fs.existsSync(path.dirname(dst))) fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(p, dst);
  rawN++;
}
info('已同步 raw/*.md: ' + rawN + ' 个文件 → ' + RAW_DST);

const copies = [
  ['aliases.json', path.join(KB_PY, 'data', 'aliases.json')],
  ['graph.json', path.join(KB_PY, 'data', 'graph.json')],
  ['img_map.json', path.join(KB_PY, 'data', 'img_map.json')],
];
for (const [name, src] of copies) {
  if (!fs.existsSync(src)) { console.warn('[sync-kb] 警告: 缺少 ' + src + '，跳过'); continue; }
  fs.copyFileSync(src, path.join(KB_DESK, name));
  info('已同步 ' + name);
}

const idxSize = fs.existsSync(path.join(KB_DESK, 'kb-index.json'))
  ? (fs.statSync(path.join(KB_DESK, 'kb-index.json')).size / 1024 / 1024).toFixed(1) + 'MB' : '?';
const idx = JSON.parse(fs.readFileSync(path.join(KB_DESK, 'kb-index.json'), 'utf8'));
info('完成: kb-index.json ' + idxSize + '（' + idx.chunks.length + ' 片段 / ' + Object.keys(idx.docs).length + ' 文档）。');
info('提示: 若已启动应用，需重启/重新加载知识库模块后生效。');