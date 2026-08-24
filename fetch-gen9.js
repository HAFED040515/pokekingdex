// fetch-gen9.js - 从官网 API 抓取缺失的 13 只第九世代宝可梦 wikitext，
// 解析基本信息(类型/特性/种族值/高度/体重)并写 raw/pokemon/*.md 与 graph.json 节点+边。
// 用法: node fetch-gen9.js [--dry]
const fs = require('fs');
const path = require('path');
const https = require('https');
const { URL } = require('url');

const DRY = process.argv.includes('--dry');
const RAW_DIR = path.join(__dirname, 'kb', 'raw', 'pokemon');
const GRAPH = path.join(__dirname, 'kb', 'graph.json');
const API = 'https://wiki.52poke.com/api.php';

// 全部缺失/未建 raw 的第九世代宝可梦（简体页面标题）
const TITLES = [
  '赛富豪', '古简蜗', '古剑豹', '古鼎鹿', '古玉鱼', '轰鸣月',            // 1000-1005
  '故勒顿', '密勒顿', '波荡水', '铁斑叶',                                // 1007-1010
  '裹蜜虫', '斯魔茶', '来悲粗茶', '够赞狗', '愿增猿', '吉雉鸡',          // 1011-1016
  '厄鬼椪', '铝钢桥龙',                                                  // 1017-1018
  '蜜集大蛇',                                                            // 1019
  '猛雷鼓', '铁头壳', '破空焰', '铁磐岩',                                // 1020-1023
  '太乐巴戈斯', '桃歹郎',                                                // 1024-1025
];

function fetchJson(url, retry = 4) {
  return new Promise((resolve, reject) => {
    const attempt = (n) => {
      const u = new URL(url);
      const req = https.get(u, { headers: { 'User-Agent': 'kb-builder/1.0' } }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
          catch (e) { (n > 0) ? setTimeout(() => attempt(n - 1), 1500) : reject(e); }
        });
      });
      req.on('error', (e) => { (n > 0) ? setTimeout(() => attempt(n - 1), 1500) : reject(e); });
    };
    attempt(retry);
  });
}

function parseInfoBox(wt) {
  // 宝可梦信息框关键字段
  const get = (key) => {
    const m = wt.match(new RegExp('\\|\\s*' + key + '\\s*=\\s*([^|\\n]*)'));
    return m ? m[1].trim() : undefined;
  };
  // 种族值块
  const stats = {};
  const sm = wt.match(/\{\{\s*种族值\s*\n([\s\S]*?)\n\}\}/);
  if (sm) {
    for (const key of ['HP', '攻击', '防御', '特攻', '特防', '速度']) {
      const m = sm[1].match(new RegExp('\\|\\s*' + key + '\\s*=\\s*(\\d+)'));
      if (m) stats[key] = Number(m[1]);
    }
  }
  const bst = Object.values(stats).reduce((a, b) => a + b, 0) || undefined;
  // 类型/特性常用繁简字符归一（graph 内均为简体）
  const norm = (s) => (s || '')
    .replace(/龍/g, '龙').replace(/電/g, '电').replace(/惡/g, '恶')
    .replace(/靈/g, '灵').replace(/鬥/g, '斗').replace(/輸/g, '输');
  const type1 = norm(get('type1'));
  const type2 = norm(get('type2'));
  return {
    name: get('name'),
    enname: get('enname'),
    species: get('species'),
    types: [type1, type2].filter(Boolean),
    abilities: [get('ability1'), get('ability2'), get('abilityh'), get('ability3')]
      .map(norm).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i),
    ndex: get('ndex'),
    height: get('height'),
    weight: get('weight'),
    catchrate: get('catchrate'),
    stats, bst,
  };
}

// 生成与现有 raw/pokemon/*.md 一致的 markdown
function toMarkdown(title, info) {
  const st = `${info.stats.HP ?? '?'}，攻击 ${info.stats['攻击'] ?? '?'}，防御 ${info.stats['防御'] ?? '?'}，特攻 ${info.stats['特攻'] ?? '?'}，特防 ${info.stats['特防'] ?? '?'}，速度 ${info.stats['速度'] ?? '?'}`;
  const lines = [];
  lines.push(`# ${title}`);
  lines.push(`> 类别: pokemon`);
  lines.push(`> 源: https://wiki.52poke.com/wiki/${encodeURIComponent(title)}`);
  lines.push('');
  lines.push('## 基础信息');
  lines.push(`- 种族值：HP ${st}${info.bst ? `，总和 ${info.bst}` : ''}`);
  if (info.ndex) lines.push(`- 全国图鉴编号：${info.ndex}`);
  lines.push(`- 属性：${info.types.join('／')}`);
  lines.push(`- 特性：${info.abilities.join('／')}`);
  if (info.species) lines.push(`- 分类：${info.species}`);
  if (info.height) lines.push(`- 身高：${info.height}`);
  if (info.weight) lines.push(`- 体重：${info.weight}`);
  if (info.catchrate) lines.push(`- 捕获率：${info.catchrate}`);
  lines.push('');
  lines.push(`${title}是宝可梦。`);
  return lines.join('\n');
}

async function main() {
  const titles = TITLES;
  const got = {};
  // 分两批，避免 URL 超长
  for (let i = 0; i < titles.length; i += 6) {
    const batch = titles.slice(i, i + 6);
    const params = new URLSearchParams({
      action: 'query', titles: batch.join('|'), prop: 'revisions',
      rvprop: 'content', rvslots: 'main', formatversion: '2', format: 'json',
      redirects: '1',
    });
    const data = await fetchJson(API + '?' + params.toString());
    await new Promise((r) => setTimeout(r, 600));
    for (const page of (data.query?.pages || [])) {
      try {
        const content = page.revisions?.[0]?.slots?.main?.content;
        if (content) got[page.title] = content;
      } catch (e) { /* skip */ }
    }
  }

  const missing = titles.filter((t) => !got[t]);
  if (missing.length) console.log('API 未返回:', missing.join(', '));

  // 解析 + 写文件 + 生成节点/边
  const g = JSON.parse(fs.readFileSync(GRAPH, 'utf8'));
  const nameIdx = new Map();
  g.nodes.forEach((n, i) => { const k = String(n.name).trim(); if (!nameIdx.has(k)) nameIdx.set(k, i); });
  const seen = new Set();
  g.edges.forEach((e) => { seen.add(e.source + '|' + e.target + '|' + e.rel); seen.add(e.target + '|' + e.source + '|' + e.rel); });

  let addedNodes = 0, addedEdges = 0;
  for (const t of titles) {
    const wt = got[t];
    if (!wt) { console.log('跳过(无数据):', t); continue; }
    const info = parseInfoBox(wt);
    const plainName = info.name || t;   // 信息框 name 可能为繁体
    // 节点主键用页面标题（简体），name 用页面标题
    const nodeName = t;
    let idx = nameIdx.get(nodeName);
    const infoObj = {
      类型: info.types,
      分类: info.species,
      特性: info.abilities,
      总种族值: info.bst,
      身高: info.height,
      体重: info.weight,
    };
    if (idx === undefined) {
      idx = g.nodes.length;
      g.nodes.push({ id: 'pokemon::' + nodeName, name: nodeName, cat: 'pokemon', info: infoObj });
      nameIdx.set(nodeName, idx);
      addedNodes++;
      console.log(`新增节点: ${nodeName} (${info.types.join('/')} ${info.abilities.join('/')})`);
    } else {
      g.nodes[idx].info = infoObj; // 刷新节点信息
    }
    // 属性边
    for (const tp of info.types) {
      const tpIdx = nameIdx.get('类型::' + tp) ?? nameIdx.get(tp);
      let tidx = g.nodes.findIndex((n) => n.cat === 'type' && n.name === tp);
      if (tidx >= 0) {
        const k = idx + '|' + tidx + '|属性';
        if (!seen.has(k)) { seen.add(k); g.edges.push({ source: idx, target: tidx, rel: '属性' }); addedEdges++; }
      }
    }
    // 特性边（ability 节点名带「（特性）」后缀）
    for (const ab of info.abilities) {
      // 九代特性均已建(/将建) ability::X（特性）
      let aidx = nameIdx.get(ab + '（特性）');
      if (aidx === undefined) {
        // 兜底：找出已有 ability 节点
        aidx = g.nodes.findIndex((n) => n.cat === 'ability' && n.name.replace('（特性）', '') === ab);
      }
      if (aidx >= 0) {
        const k = idx + '|' + aidx + '|特性';
        if (!seen.has(k)) { seen.add(k); g.edges.push({ source: idx, target: aidx, rel: '特性' }); addedEdges++; }
      } else {
        console.log(`  [!] 特性节点缺失: ${ab}（特性）`);
      }
    }
    // 写 raw markdown
    if (!DRY) {
      const fn = encodeURIComponent(nodeName).replace(/%2F/g, '/') + '.md';
      fs.writeFileSync(path.join(RAW_DIR, fn), toMarkdown(nodeName, info), 'utf8');
    }
  }

  if (!DRY) {
    g.stats = { nodes: g.nodes.length, edges: g.edges.length };
    const tmp = GRAPH + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(g), 'utf8');
    fs.renameSync(tmp, GRAPH);
    console.log('已写回 graph.json:', g.nodes.length, '节点 /', g.edges.length, '边');
  } else {
    console.log('（干跑，未写回）');
  }
  console.log('新增节点:', addedNodes, '新增边:', addedEdges);
  // 刷新孤立 point 检查
  const deg = new Array(g.nodes.length).fill(0);
  g.edges.forEach((e) => { deg[e.source]++; deg[e.target]++; });
  const iso = g.nodes.map((n, i) => i).filter((i) => !deg[i]);
  console.log('更新后孤立点:', iso.length, iso.reduce((o, i) => { o[g.nodes[i].cat] = (o[g.nodes[i].cat] || 0) + 1; return o; }, {}));
}

main().catch((e) => { console.error(e); process.exit(1); });