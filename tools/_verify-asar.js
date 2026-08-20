// 打包产物核对：确认 app.asar 包含「数据继承」机制（开发辅助）
const fs = require('fs');
const asar = require('@electron/asar');
const target = 'dist/win-unpacked/resources/app.asar';
const s = asar.extractFile(target, 'electron-main.js').toString('utf8');
const checks = {
  含继承日志标记: s.includes('[数据继承]'),
  含多源聚合: s.includes('mergeDataSources'),
  含系统备份迁移候选: s.includes("APP_NAME, 'pokemon-data.json'"),
  含读后回写: s.includes('已回写完整数据'),
  '含 king 缓存双写': s.includes("DATA_SYS_BACKUP_DIR(), 'king-cache.json'")
};
for (const [k, v] of Object.entries(checks)) console.log(v ? 'OK  ' : 'MISS', k);
console.log('asar 生成时间:', new Date(fs.statSync(target).mtime).toLocaleString());
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);