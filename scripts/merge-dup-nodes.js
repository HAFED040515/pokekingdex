// merge-dup-nodes.js - 图谱去重：合并不满信息的重复节点（同 id 出现两次，保留 info 更完整者）
// 用法: node scripts/merge-dup-nodes.js
// 输出: 覆盖 kb/graph.json 与 kb/graph.json.gz；合并前自动备份 graph.json.bak-merge
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const FILE = path.join(__dirname, '..', 'kb', 'graph.json');
const graph = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const { nodes, edges } = graph;

// 1) 按 id 分组找重复
const byId = new Map();
nodes.forEach((n, i) => {
  if (!byId.has(n.id)) byId.set(n.id, []);
  byId.get(n.id).push(i);
});
const dupGroups = [...byId.values()].filter((arr) => arr.length > 1);
if (!dupGroups.length) { console.log('无重复节点，无需合并'); process.exit(0); }

const keepIdx = new Set();
const remap = new Int32Array(nodes.length).fill(-1);
for (const group of dupGroups) {
  // 保留 info 字段最丰富（键最多）的节点
  let best = group[0], bestKeys = -1;
  for (const i of group) {
    const info = nodes[i].info;
    const nk = info && typeof info === 'object' ? Object.keys(info).length : 0;
    if (nk > bestKeys) { best = i; bestKeys = nk; }
  }
  for (const i of group) { remap[i] = best; if (i !== best) keepIdx.add(best); }
  console.log('合并 [' + nodes[best].id + ']: 下标 ' + group.join(',') + ' → 保留 #' + best + '（info 键数 ' + bestKeys + '）');
}

// 2) 过滤掉被去重的节点，重建下标
const keep = nodes.map((_, i) => (remap[i] >= 0 ? keepIdx.has(i) : true) ? i : -1).filter((i) => i >= 0);
const newIdx = new Int32Array(nodes.length).fill(-1);
keep.forEach((old, nw) => { newIdx[old] = nw; });
const newNodes = keep.map((old) => nodes[old]);

// 3) 边重映射：去掉自环 & 重复边
const seen = new Set();
const newEdges = [];
let dropped = 0;
for (const e of edges) {
  const s = newIdx[remap[e.source] >= 0 ? remap[e.source] : e.source];
  const t = newIdx[remap[e.target] >= 0 ? remap[e.target] : e.target];
  if (s === t) { dropped++; continue; }
  const key = s + '|' + t + '|' + e.rel;
  if (seen.has(key)) { dropped++; continue; }
  seen.add(key);
  newEdges.push({ source: s, target: t, rel: e.rel });
}

graph.nodes = newNodes;
graph.edges = newEdges;
graph.stats = { nodes: newNodes.length, edges: newEdges.length };

fs.copyFileSync(FILE, FILE + '.bak-merge');
const out = JSON.stringify(graph);
fs.writeFileSync(FILE, out, 'utf8');
fs.writeFileSync(FILE + '.gz', zlib.gzipSync(out, { level: 9 }));
console.log('完成: ' + nodes.length + '→' + newNodes.length + ' 节点, ' + edges.length + '→' + newEdges.length + ' 边（丢弃 ' + dropped + '）');