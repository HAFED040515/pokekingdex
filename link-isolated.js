// 连接最后7个孤立点（全部基于 raw 文档/官网真实数据）
// 1. 数据卡 -> 宝可全能竞技赛巨蛋（文档：用竞技点数在巨蛋兑换）
// 2. 王冠 -> 银色王冠/金色王冠（文档：「王冠列表」章节明确列出）
// 3. 警戒眼镜（道具）-> 拍落（招式）（文档：不会陷入拍落状态）
// 4. 湖泊競技場 -> 对战变革系列10个竞技场（文档：皆是「對戰变革/變革中的競技場」）
// 5. 红莲湿地（新节点，raw 有父文档 紅蓮濕地.md）-> 洗翠地区/亚克诺姆/眷恋云，并连上两个子页面
// 6. 替换箱（道具）-> 不可思议迷宫（新节点，多份 item 文档含「不可思议迷宫系列」章节）
const fs = require('fs');
const path = require('path');

const GP = path.join(__dirname, 'kb', 'graph.json');
const g = JSON.parse(fs.readFileSync(GP, 'utf8'));
const nodes = g.nodes, edges = g.edges;

// 备份
const bak = path.join(__dirname, 'kb', 'graph.json.bak-pre-isolated');
fs.copyFileSync(GP, bak);
console.log('备份 ->', bak);

const nameIdx = new Map();
nodes.forEach((n, i) => { const k = String(n.name).trim(); if (!nameIdx.has(k)) nameIdx.set(k, i); });
const edgeKey = new Set();
edges.forEach((e) => { edgeKey.add(e.source + '|' + e.target + '|' + e.rel); edgeKey.add(e.target + '|' + e.source + '|' + e.rel); });

const added = [];
// 新增节点遵循既有 schema：id 为 "cat::名字"，info 为对象
function addNode(name, cat, info) {
  if (nameIdx.has(name)) return nameIdx.get(name);
  nodes.push({ name, cat, id: cat + '::' + name, info: { 简介: info } });
  const idx = nodes.length - 1;
  nameIdx.set(name, idx);
  return idx;
}
function addEdge(fromName, toName, rel, note) {
  const f = nameIdx.get(fromName), t = nameIdx.get(toName);
  if (f === undefined || t === undefined) { console.log('跳过（节点缺失）:', fromName, '->', toName); return; }
  if (f === t) return;
  const k = f + '|' + t + '|' + rel;
  if (edgeKey.has(k)) return;
  edgeKey.add(k);
  edges.push({ source: f, target: t, rel });
  added.push('[' + nodes[f].cat + ']' + fromName + ' --' + rel + '--> [' + nodes[t].cat + ']' + toName + (note ? '  (' + note + ')' : ''));
}

// 1. 数据卡
addEdge('数据卡', '宝可全能竞技赛巨蛋', '相关', '文档：用竞技点数在巨蛋兑换');
// 2. 王冠
addEdge('王冠', '银色王冠（道具）', '相关', '文档「王冠列表」');
addEdge('王冠', '金色王冠（道具）', '相关', '文档「王冠列表」');
// 3. 警戒眼镜
addEdge('警戒眼镜（道具）', '拍落（招式）', '相关', '文档：不会陷入拍落状态');
// 4. 湖泊競技場 -> 对战变革系列
const series = ['城堡競技場', '天文台競技場', '娛樂戲院競技場', '日落競技場', '水上競技場', '水晶競技場',
  '熔岩競技場', '街道競技場', '閘門競技場', '陽光公園競技場'];
for (const s of series) addEdge('湖泊競技場', s, '相关', '对战变革中的竞技场');
// 5. 红莲湿地（新节点）
addNode('红莲湿地', 'place', '洗翠地区的区域，三大湖泊之一的立志湖位于此区域，金刚聚落建立在立志湖西畔，环境以湿地为主。');
addEdge('红莲湿地', '洗翠地区', '相关', '文档：红莲湿地是洗翠地区的区域');
addEdge('红莲湿地', '亚克诺姆', '相关', '文档：任务M21中亚克诺姆出现在立志湖洞窟');
addEdge('红莲湿地', '眷恋云', '相关', '文档：眷恋云出现在绯红沼');
addEdge('红莲湿地/地图', '红莲湿地', '相关', '子页面');
addEdge('红莲湿地/宝可梦', '红莲湿地', '相关', '子页面，父文档主条目');
addEdge('红莲湿地/地图', '红莲湿地/宝可梦', '相关', '同区子页面');
// 6. 替换箱 -> 不可思议迷宫（新节点）
addNode('不可思议迷宫', 'theme', '宝可梦不可思议迷宫系列，以迷宫探索为主要玩法的游戏系列，可在迷宫中更换队长等。');
addEdge('替换箱（道具）', '不可思议迷宫', '相关', '文档：在迷宫中更换队长（机关箱）');

// 统计 & 校验孤立点
const deg = new Array(nodes.length).fill(0);
edges.forEach((e) => { deg[e.source]++; deg[e.target]++; });
const iso = nodes.map((n, i) => i).filter((i) => !deg[i]);
console.log('\n=== 新增边 ' + added.length + ' 条 ===');
added.forEach((a) => console.log(a));
console.log('\n=== 剩余孤立点: ' + iso.length + ' ===');
iso.forEach((i) => console.log('[' + i + '][' + nodes[i].cat + '] ' + nodes[i].name));

g.stats = { nodes: nodes.length, edges: edges.length };
const tmp = GP + '.tmp';
fs.writeFileSync(tmp, JSON.stringify(g), 'utf8');
fs.renameSync(tmp, GP);
console.log('\n已写回', 'nodes:', nodes.length, 'edges:', edges.length);