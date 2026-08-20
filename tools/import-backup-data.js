// 数据救援/迁移工具：将历史备份与现有数据(多源)合并为并集，
// 写入当前用户数据目录与 AppData 系统备份目录。
// 用法: node tools/import-backup-data.js
// 幂等：重复运行结果相同（并集合并）。
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

const SRC_FILES = [
  path.join(root, 'backup', 'data-2026-08-20', 'pokemon-data-portable-203.json'),
  path.join(root, 'backup', 'data-2026-08-20', 'pokemon-data-dev-122.json'),
  path.join(root, 'backup', 'data-2026-08-20', 'pokemon-data-legacy-122.json'),
  path.join(root, '.userdata', 'pokemon-data.json')
];
const TARGETS = [
  path.join(root, '.userdata', 'pokemon-data.json'),
  path.join(process.env.APPDATA, '宝可梦天王图鉴', 'pokemon-data.json')
];

function readData(f) {
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; }
}
function merge(target, src) {
  target.caught = [...new Set([...(target.caught || []), ...(src.caught || [])])];
  Object.assign(target.overrides, src.overrides || {});
  return target;
}

// 合并全部来源
let merged = { caught: [], overrides: {} };
for (const f of SRC_FILES) {
  const d = readData(f);
  if (d) {
    merged = merge(merged, d);
    console.log('+', path.relative(root, f), '-> caught', d.caught ? d.caught.length : 0);
  } else {
    console.log('  (跳过) 不存在', path.relative(root, f));
  }
}

// 逐个写入目标：已有目标文件先并入，保证不覆盖已存数据
for (const t of TARGETS) {
  const cur = readData(t);
  const out = cur ? merge(cur, { caught: merged.caught, overrides: merged.overrides }) : { caught: merged.caught.slice(), overrides: { ...merged.overrides } };
  fs.mkdirSync(path.dirname(t), { recursive: true });
  const tmp = t + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(out), 'utf8');
  fs.renameSync(tmp, t);
  console.log('写入', t, '-> caught', out.caught.length, '/ overrides', Object.keys(out.overrides).length, '(含 __removed:', (out.overrides.__removed || []).length, ')');
}