// 打包前门禁：检查 DeepSeek 配置是否就绪，防止打包版漏配 kb-config.json 导致问答无法调用模型。
// 通过条件(任一)：
//   1) 项目内 .userdata/kb-config.json 存在且含合法 deepseek_api_key（sk- 开头）
//   2) 环境变量 DEEPSEEK_API_KEY 已设置(electron-main.js 运行时优先取环境变量)
// 放行开关：设置环境变量 KB_SKIP_CONFIG_CHECK=1 可跳过本检查（仅打印警告）。
const fs = require('fs');
const path = require('path');

const anything = () => {
  const cfgFile = path.join(__dirname, '..', '.userdata', 'kb-config.json');
  let why = '';
  try {
    if (!fs.existsSync(cfgFile)) why = '.userdata/kb-config.json 不存在';
    else {
      const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
      const k = cfg && cfg.deepseek_api_key;
      if (typeof k === 'string' && /^sk-/.test(k)) return { ok: true, key: k.slice(0, 7) + '***' };
      why = 'deepseek_api_key 缺失或格式不正确(' + JSON.stringify(typeof k === 'string' ? k.slice(0, 6) + '***' : k) + ')';
    }
  } catch (e) { why = '读取失败: ' + e.message; }
  return { ok: false, why };
};

const r = anything();
if (r.ok) {
  console.log('[prebuild] kb-config.json 检查通过 (' + r.key + ')');
  process.exit(0);
}
if (process.env.DEEPSEEK_API_KEY) {
  console.warn('[prebuild] 未找到可用 .userdata/kb-config.json (' + r.why + ')，但已设置环境变量 DEEPSEEK_API_KEY，继续打包。');
  process.exit(0);
}
if (process.env.KB_SKIP_CONFIG_CHECK === '1') {
  console.warn('[prebuild] 警告: kb-config.json 缺失且未设环境变量，本检查被 KB_SKIP_CONFIG_CHECK=1 跳过。');
  console.warn('[prebuild] 打包版知识库问答将无法调用 DeepSeek（仅本地摘要作答）。');
  process.exit(0);
}
console.error('[prebuild] ✗ 未找到可用的 DeepSeek 配置: ' + r.why);
console.error('[prebuild] 请先创建 .userdata/kb-config.json，内容为 { "deepseek_api_key": "sk-xxxx" }，');
console.error('[prebuild] 否则打包版问答无法调用模型（会被迫降级为本地摘要，详见 README v1.5.2）。');
console.error('[prebuild] 若确实暂不配置，可设置环境变量 KB_SKIP_CONFIG_CHECK=1 跳过本检查。');
process.exit(1);