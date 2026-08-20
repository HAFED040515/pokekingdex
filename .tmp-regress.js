// 回归测试：修复后招式/特性效果题应能命中本地并作答
process.env.DEEPSEEK_API_KEY = JSON.parse(require('fs').readFileSync('C:/Users/86187/Desktop/HAFED/PokeKingDex/.userdata/kb-config.json', 'utf8')).deepseek_api_key || '';
const kb = require('./kb.js');
const QS = [
  // 招式效果
  '剑舞的效果？', '剑舞这个招式有什么效果', '健美的作用？', '高速移动的效果？', '硬撑在异常状态下的威力？',
  '尖石攻击的命中率？', '影子球的威力？', '猛毒的中毒概率？', '龙星群的威力？', '破坏死光是什么分类？',
  '守住的作用？', '逆鳞的副作用？', '电磁波的效果？', '能量球的威力？', '影子偷袭的PP值？',
  // 特性效果
  '猛火特性的效果？', '静电特性效果？', '自然恢复的效果？', '悠游自如的作用？', '分析的特性？',
  '火焰之躯的作用？', '大力士的效果？', '多鳞的效果？', '避雷针的作用？', '恶作剧之心的效果？',
  // 短效果段曾被索引丢弃的条目(索引重建后应能作答)
  '三连钻的效果？', '同台共演的效果？', '黑暗气旋的效果？', '仆斩的效果？', '全开猛撞的效果？', '搬岩特性的效果？',
  // 已知可答的应保持正常
  '十万伏特的威力是多少？', '喷火龙的种族值总和是多少？'
];
(async () => {
  for (const q of QS) {
    const t0 = Date.now();
    const r = await kb.qa(q);
    const dt = ((Date.now() - t0) / 1000).toFixed(1);
    const a = String(r.answer || '').replace(/\s+/g, ' ').slice(0, 110);
    const stat = /本地未能确认|知识库中未检索|直接相关的内容/.test(r.answer) ? 'MISS' : (r.fallback ? 'FALLBACK' : 'OK');
    console.log('[' + stat + '] (' + dt + 's) ' + q);
    console.log('       ' + a);
  }
})().catch((e) => { console.log('ERR:', e); process.exit(2); });