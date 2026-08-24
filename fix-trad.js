// fix-trad.js - 将 9 个繁体异常宝可梦节点名改为简体（与 raw 文档对齐），
// 使 build-links 等按名字精确匹配的连接器能命中。
// 用法: node fix-trad.js
const fs = require('fs');

const GRAPH = require('path').join(__dirname, 'kb', 'graph.json');

// 繁体节点名 -> 简体（来自官网简体文档一致译名）
const RENAME = {
  '仆斬將軍': '仆刀将军',
  '引夢貘人': '引梦貘人',
  '摩魯蛾': '摩鲁蛾',
  '武道熊師': '武道熊师',
  '燈罩夜菇': '灯罩夜菇',
  '索爾迦雷歐': '索尔迦雷欧',
  '螺釘地鼠': '螺钉地鼠',
  '颤弦蠑螈': '颤弦蝾螈',
  '魔牆人偶': '魔墙人偶',
};

const g = JSON.parse(fs.readFileSync(GRAPH, 'utf8'));
let n = 0;
for (const node of g.nodes) {
  const to = RENAME[node.name];
  if (to) {
    console.log(`改名: ${node.name} -> ${to} (${node.id})`);
    node.name = to;
    node.id = 'pokemon::' + to;
    n++;
  }
}
g.stats = { nodes: g.nodes.length, edges: g.edges.length };
const tmp = GRAPH + '.tmp';
fs.writeFileSync(tmp, JSON.stringify(g), 'utf8');
fs.renameSync(tmp, GRAPH);
console.log(`完成，共改名 ${n} 个节点`);