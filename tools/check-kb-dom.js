// 校验 index.html 是否包含 app.js 中所有引用的 DOM id（开发辅助，不参与打包）
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const ids = new Set([...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const used = [...new Set([...app.matchAll(/\$\('#([^']+)'\)/g)].map((m) => m[1]))];
const missing = used.filter((u) => !ids.has(u));
console.log('html ids:', ids.size, '| app.js 引用:', used.length);
if (missing.length) {
  console.log('MISSING:', missing.join(', '));
  process.exit(1);
}
console.log('OK: 所有 app.js 引用的 DOM id 均存在');