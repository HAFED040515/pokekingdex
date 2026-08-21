// 打包后自动补齐：把 .userdata/kb-config.json 复制到便携版输出目录的 data/ 下，
// 让 dist[(-new)]/win-unpacked/宝可梦天王图鉴.exe 开箱即可调用 DeepSeek 问答，防止再次漏配。
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const cfgFile = path.join(root, '.userdata', 'kb-config.json');
if (!fs.existsSync(cfgFile)) {
  console.warn('[postbuild] 未找到 .userdata/kb-config.json，跳过自动补齐（打包版问答将仅有本地摘要）。');
  process.exit(0);
}
let cfg = null;
try { cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); } catch (e) { /* 交给下面判断 */ }
if (!cfg || typeof cfg.deepseek_api_key !== 'string') {
  console.warn('[postbuild] kb-config.json 不含合法 deepseek_api_key，跳过自动补齐。');
  process.exit(0);
}

// electron-builder 默认输出到 dist；README 记录的 EBUSY 临时输出目录 dist-new 也一并补齐。
const outDirs = ['dist', 'dist-new'];
let done = 0;
for (const d of outDirs) {
  const exeDir = path.join(root, d, 'win-unpacked');
  if (!fs.existsSync(exeDir)) continue; // 该输出目录本次未生成
  const dataDir = path.join(exeDir, 'data');
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  fs.copyFileSync(cfgFile, path.join(dataDir, 'kb-config.json'));
  console.log('[postbuild] 已复制 kb-config.json → ' + dataDir + ' (便携版开箱即用)');
  done++;
}
if (!done) console.warn('[postbuild] 未找到 win-unpacked 输出目录（electron-builder 可能未生成 or 输出到自定义目录），请手动放置 kb-config.json。');