// kb.js - 宝可梦知识库检索模块（主进程）
// 由 52poke-kb(Python) 移植而来：加载预构建的 JSON 索引，提供
// 分词(BM25 查询分词) + 检索 + 实体归一 + 在线兜底 + DeepSeek 生成 + 图谱子图 + 文档渲染。
// 数据: kb/kb-index.json(索引) kb/graph.json(图谱) kb/aliases.json(别名) kb/img_map.json(图片映射)
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const zlib = require('zlib');

// ---------- 配置 ----------
// 注意：DeepSeek 密钥只从环境变量(或主进程注入的用户配置)读取，绝不硬编码/入库。
const CFG = {
  ext_api: 'https://wiki.52poke.com/api.php',
  deepseek: {
    base: 'https://api.deepseek.com',
    api_key: process.env.DEEPSEEK_API_KEY || '',
    model: 'deepseek-chat'
  }
};

const ROOT = __dirname;

// kb/raw 在打包时移出 asar(extraResources → resources/kb/raw)，此处做双路径兼容：
// 开发模式读 app 目录，打包(electron)模式优先读 resources 目录
function kbRawPath(rel) {
  const dev = path.join(ROOT, 'kb', 'raw', rel);
  if (fs.existsSync(dev)) return dev;
  if (process.versions && process.versions.electron) {
    const ext = path.join(process.resourcesPath, 'kb', 'raw', rel);
    if (fs.existsSync(ext)) return ext;
  }
  return dev;
}

let _kb = null;            // 索引对象
let _graph = null;         // {nodes, edges, stats}
let _aliases = null;       // {别名: 规范名}
let _imgMap = null;        // {中文名: img/pokemon/xxx.png}

function file(p) { return path.join(ROOT, 'kb', p); }

function loadJson(p) {
  try { return JSON.parse(fs.readFileSync(file(p), 'utf8')); } catch (e) { return null; }
}

let _ctype = null;
function getTypechart() {
  if (_ctype) return _ctype;
  _ctype = loadJson('typechart.json');
  return _ctype;
}

function getKb() {
  if (_kb) return _kb;
  const data = loadJson('kb-index.json');
  if (!data) return null;
  // 倒排索引构建词典 Trie 加速查询分词
  const trie = new Map();
  for (const term of data.lexicon || []) {
    let node = trie;
    for (const ch of term) {
      if (!node.has(ch)) node.set(ch, new Map());
      node = node.get(ch);
    }
    node.set('$', true);
  }
  _kb = { ...data, trie };
  return _kb;
}
// 图谱数据约 49MB：改为“异步加载 + 缓存”避免阻塞主进程。
// getGraph() 仅同步读缓存（未就绪返回 null，不触发加载）。
// loadGraphAsync() 首次调用后台加载并返回 Promise，重复调用直接返回缓存。
let _graphLoading = null;
function getGraph() { return _graph || null; }
// 图谱文件路径：开发模式直接使用项目 kb/graph.json（治理可写回源码数据）；
// 打包模式 asar 只读，若有用户数据目录覆盖文件（治理保存产物）则优先读取，保证重启后治理结果生效。
function graphJsonPath() {
  if (global.__IS_PACKAGED__ && global.__KB_DATA_DIR__) {
    const ov = path.join(global.__KB_DATA_DIR__, 'kb-graph.json');
    if (fs.existsSync(ov)) return ov;
  }
  return file('graph.json');
}
// 图谱治理保存：写回 graph.json（开发模式项目文件 / 打包模式用户数据目录），并更新内存缓存与统计。
function saveGraph(graph) {
  if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) return { ok: false, error: '图谱数据无效' };
  graph.stats = { nodes: graph.nodes.length, edges: graph.edges.length };
  const target = global.__IS_PACKAGED__ && global.__KB_DATA_DIR__
    ? path.join(global.__KB_DATA_DIR__, 'kb-graph.json')
    : file('graph.json');
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = target + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(graph), 'utf8');
    fs.renameSync(tmp, target); // 原子替换，避免写入中断损坏文件
    // 同步维护 gzip 副本（读盘优先用 .gz，体积省 92%，加速首启加载）
    const tmpGz = target + '.gz.tmp';
    fs.writeFileSync(tmpGz, zlib.gzipSync(JSON.stringify(graph), { level: 9 }));
    fs.renameSync(tmpGz, target + '.gz');
  } catch (err) {
    return { ok: false, error: String(err) };
  }
  _graph = graph;
  return { ok: true, filePath: target, nodes: graph.nodes.length, edges: graph.edges.length };
}
// 图谱文件读取：优先 .gz（体积约为原文件 8%，IO 更少）；无 gz 时退回明文。
function readGraphFile(p) {
  const gz = p + '.gz';
  if (fs.existsSync(gz)) return zlib.gunzipSync(fs.readFileSync(gz));
  return fs.readFileSync(p, 'utf8');
}
function loadGraphAsync() {
  if (_graph) return Promise.resolve(_graph);
  if (_graphLoading) return _graphLoading;
  _graphLoading = new Promise((resolve) => {
    setImmediate(() => {
      try {
        _graph = JSON.parse(readGraphFile(graphJsonPath()));
      } catch (e) {
        _graph = null;
      }
      finally { _graphLoading = null; resolve(_graph || null); }
    });
  });
  return _graphLoading;
}
// kb 索引约 49.8MB：与图谱一致采用「异步加载 + 缓存」，启动后台预热后首问即秒回。
// 未预热到位时 qa() 会在此等待，避免同步解析阻塞主进程事件循环过久。
let _kbLoading = null;
function loadKbAsync() {
  if (_kb) return Promise.resolve(_kb);
  if (_kbLoading) return _kbLoading;
  _kbLoading = new Promise((resolve) => {
    setImmediate(() => {
      try { getKb(); }
      finally { _kbLoading = null; resolve(_kb || null); }
    });
  });
  return _kbLoading;
}
function getAliases() { if (!_aliases) { const d = loadJson('aliases.json'); _aliases = d && d.aliases ? d.aliases : (d || {}); } return _aliases; }
function getImgMap() { if (!_imgMap) _imgMap = loadJson('img_map.json') || {}; return _imgMap; }

// ---------- 分词 ----------
// 常见单字虚词(与 Python kb.STOP1 一致)
const STOP1 = new Set('的一了是不我他她它你我们你们他们它们有这是个那就都也已于与和或及在到对从把被又再很能会要没多少可最却而但只还更加抓打捕逮'.split(''));

function tokenize(text) {
  const kb = getKb();
  if (!kb) return [];
  const out = [];
  let i = 0;
  const s = text;
  const n = s.length;
  while (i < n) {
    const ch = s[i];
    // 英文/数字 token
    if (/[A-Za-z0-9]/.test(ch)) {
      let j = i;
      while (j < n && /[A-Za-z0-9]/.test(s[j])) j++;
      out.push(s.slice(i, j).toLowerCase());
      i = j;
      continue;
    }
    if (!/[\u4e00-\u9fff]/.test(ch)) { i++; continue; }
    // 词典最大匹配(最长 5 字)
    let hit = null;
    for (let len = Math.min(5, n - i); len >= 1; len--) {
      const w = s.substr(i, len);
      let node = kb.trie;
      let ok = true;
      for (const c of w) {
        if (!node.has(c)) { ok = false; break; }
        node = node.get(c);
      }
      if (ok && node.has('$')) { hit = w; break; }
    }
    if (hit) {
      out.push(hit);
      i += hit.length;
    } else {
      // 单字: 仅保留有意义单字(过滤停用词/标点)
      if (!STOP1.has(ch)) {
        out.push(ch);
      }
      i++;
    }
  }
  return out.filter(Boolean);
}

// ---------- 检索(BM25, 与 Python 一致) ----------
const BOOST_BASIC = 1.5;
const BOOST_TITLE = 1.8;
const CAT_CN = { pokemon: '宝可梦', move: '招式', ability: '特性', item: '道具', place: '地点' };

function search(q, top_k = 8) {
  const kb = getKb();
  if (!kb) return [];
  const qtoks = tokenize(q).filter((t) => t.length >= 1);
  if (!qtoks.length || !kb.chunks.length) return [];
  const { N, df, postings } = kb;
  const avg = kb.avg || 1;
  // 候选集: 查询 token 命中倒排的并集; 全部未命中时兜底全量扫描
  let cand = null;
  if (postings) {
    cand = new Set();
    for (const t of qtoks) {
      const lst = postings[t];
      if (lst) for (const c of lst) cand.add(c);
    }
  }
  let candArr;
  if (cand && cand.size) {
    candArr = [...cand].filter((c) => c < kb.chunks.length).sort((a, b) => a - b);
  } else {
    candArr = kb.chunks.map((_, i) => i); // 全量兜底
  }
  const countSub = (body, t) => {
    if (!body) return 0;
    let n = 0, idx = 0;
    while ((idx = body.indexOf(t, idx)) !== -1) { n++; idx += t.length; }
    return n;
  };
  const defaultIdf = Math.log(1 + (N + 0.5) / 1.5);
  const hits = [];
  for (const ci of candArr) {
    const c = kb.chunks[ci];
    // 子串计数近似词频(与 jieba 切词解耦), body 不含任何查询词则跳过
    let hasAny = false;
    let score = 0;
    let tfSize = 1;
    for (const t of qtoks) {
      const f = countSub(c.body, t);
      if (!f) continue;
      hasAny = true;
      const idf = df[t] ? Math.log(1 + (N - df[t] + 0.5) / (df[t] + 0.5)) : defaultIdf;
      score += idf * (f * 2.2) / (f + 1.2 * (1 - 0.75 + 0.75 * tfSize / Math.max(avg, 1)));
    }
    if (!hasAny) continue;
    if (c.sec === '基础信息') score *= BOOST_BASIC;
    if (c.title && qtoks.some((t) => c.title.includes(t))) score *= BOOST_TITLE;
    const doc = kb.docs[c.doc] || {};
    let title = doc.title || c.doc;
    if ((kb.title_cnt || {})[title] > 1) title += '（' + (CAT_CN[doc.cat] || doc.cat) + '）';
    hits.push({
      score: Math.round(score * 10000) / 10000,
      doc: c.doc,
      title,
      cat: c.cat || doc.cat || '',
      url: doc.url || '',
      sec: c.sec || '',
      snippet: snippet(c.body, qtoks),
      meta: kb.metas[c.doc] || {}
    });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, top_k);
}

function snippet(body, qtoks, length = 180) {
  let pos = body.length;
  for (const t of qtoks) {
    const i = body.indexOf(t);
    if (i >= 0 && i < pos) pos = i;
  }
  const s = Math.max(0, pos - 40);
  const frag = body.slice(s, s + length).replace(/\n/g, ' ');
  return (s > 0 ? '…' : '') + frag + (s + length < body.length ? '…' : '');
}

// ---------- 问题清洗 / 实体归一 / 编号路由 ----------
const ATYPE_CHARS = '火水草电冰格斗毒地飞行超虫岩龙鬼恶钢妖';
const ATYPE_COMB = new RegExp('([' + ATYPE_CHARS + '])(?:加|加上|和|与|及)[\\s的]*([' + ATYPE_CHARS + '])');
const SEARCH_WEAK = ['哪里', '哪儿', '在哪', '从哪', '怎么', '为什么', '如何', '什么', '哪些', '哪个', '咋', '那里'];
const ENUM_WORDS = ['有哪些', '哪些', '有哪', '所有', '全部', '列出', '一览', '总共', '几个', '多少个', '分别有', '有那些', '有几'];
const NDEX_RX = /(?:图鉴|全国图鉴|编号|#|n\.?o\.?)?\s*0*(\d{1,4})\s*(?:号|只|号吗)?$/i;
const NDEX_NOISE = ['威力', '命中', '种族值', '速度', '攻击', '防御', '特攻', '特防', '体重', '身高', '坐标', '第', '集', '话', '级', '卷', '页', '代'];
// 对比类问题：需要同时命中多个目标，扩大检索范围
const COMPARE_RX = /(相比|对比|谁更|哪个更|比起|比不上|超过|不如|胜过|更高|更快|更强|谁(的)?(速度|攻击|防御|特攻|特防|种族值)|高低|快慢|差距)/;
// 属性相克类问题：需要注入相克表辅助作答
const WEAK_RX = /(弱点|克制|克制关系|相克|效果绝佳|抵抗|免疫|什么属性|怎么打|打不过|被[^，。]{1,4}克)/;

function cleanQuestion(q) {
  q = q.trim();
  for (const p of ['请问', '我想知道', '我想问', '帮我查一下', '帮我查查', '帮我看看', '帮我查', '查一下', '介绍一下', '关于', '麻烦问下', '问一下']) {
    if (q.startsWith(p) && q.length > p.length) q = q.slice(p.length).trim();
  }
  q = q.replace(/[？?啊呢吗吧。. ]+$/, '');
  q = q.replace(ATYPE_COMB, '$1/$2');
  return q;
}

function isEnum(q) { return ENUM_WORDS.some((w) => q.includes(w)); }
function stripSearchWeak(q) {
  for (const w of SEARCH_WEAK) q = q.split(w).join('');
  return q.replace(/[的了吗呢吧。 ]+$/g, '');
}

function normalizeEntity(q, kb) {
  const aliases = getAliases();
  if (!aliases || !kb) return [q, []];
  const stripped = q.trim();
  const hits = [];
  const titles = new Set(Object.keys(kb.docs).map((uid) => uid.split('::')[1]));
  if (aliases[stripped] && titles.has(aliases[stripped])) return [aliases[stripped], [[stripped, aliases[stripped]]]];
  if (q.length <= 60) {
    const presents = [...titles].filter((t) => t.length >= 3 && q.includes(t));
    const keys = Object.keys(aliases).sort((a, b) => b.length - a.length);
    // 基于「原问题」的命中位置做替换：一次遍历记录不重叠的别名命中，
    // 避免「大力」在变成「大力士（特性）」后再命中自身前缀被二次替换成「豪力」。
    const occ = []; // {start, end, a, canon}
    for (const a of keys) {
      if (a.length < 2) continue;
      if (occ.length >= 3) break;
      if (q.split(a).length - 1 !== 1) continue;
      const canon = aliases[a];
      if (!titles.has(canon)) continue;
      if (presents.some((t) => a !== canon && t.includes(a))) continue;
      const i = q.indexOf(a);
      const overlap = occ.some((o) => !(o.end <= i || o.start >= i + a.length));
      if (overlap) continue;
      occ.push({ start: i, end: i + a.length, a, canon });
    }
    // 从后往前替换，避免位移破坏后续位置
    for (const o of occ.sort((x, y) => y.start - x.start)) {
      q = q.slice(0, o.start) + o.canon + q.slice(o.end);
      hits.push([o.a, o.canon]);
    }
  }
  return [q, hits];
}

function ndexPick(q, kb) {
  const s = q.trim();
  if (!s || s.length > 12) return null;
  if (NDEX_NOISE.some((w) => s.includes(w))) return null;
  const m = NDEX_RX.exec(s);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  if (!(n >= 1 && n <= 10000)) return null;
  for (const uid of Object.keys(kb.metas)) {
    const meta = kb.metas[uid];
    try {
      if (typeof meta.ndex === 'string' && parseInt(meta.ndex.replace(/^0+/, '') || 0, 10) === n) {
        return [uid, meta];
      }
    } catch (e) { /* continue */ }
  }
  return null;
}

function localRelevant(nq, hits) {
  if (!hits || !hits.length) return false;
  const toks = new Set(tokenize(nq).filter((t) => t.length >= 2));
  if (nq.length <= 30) toks.add(nq.trim().toLowerCase());
  for (const h of hits.slice(0, 3)) {
    const hay = ((h.title || '') + (h.snippet || '')).toLowerCase();
    if ([...toks].some((t) => t && hay.includes(t))) return true;
  }
  // 名称子串兜底: 问题含某个命中文档的去括号核心名(如「仆斩」不在词典时仍视为本地相关)
  const cores = hits.slice(0, 3).map((h) => (h.title || '').split(/[（(]/)[0]).filter((t) => t && t.length >= 2);
  if (cores.some((t) => nq.includes(t))) return true;
  return false;
}

// ---------- 在线百科兜底 ----------
function requestUrl(urlStr, timeout = 8000) {
  return new Promise((resolve) => {
    const u = new URL(urlStr);
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request({
      host: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + u.search,
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        'Accept-Encoding': 'identity'
      }
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve(data));
    });
    req.setTimeout(timeout, () => req.destroy());
    req.on('error', () => resolve(null));
    req.end();
  });
}

// 在线百科兜底
// 从问题中提取核心检索词：去掉疑问、动作虚词，避免整句搜索导致无关结果
const EXT_WEAK = ['在哪里', '在哪儿', '在哪', '哪里', '哪儿', '怎么', '如何', '为什么', '什么地方', '哪些', '哪个', '为何', '捕捉', '捕获', '获取', '遇到', '出现', '请问', '多少', '什么', '吗', '呢', '啊', '吧'];
function extQuery(q) {
  let s = q.replace(/[？?。.!！，,、；; ]/g, '');
  for (const w of EXT_WEAK) s = s.split(w).join('');
  s = s.replace(/[的了吗呢吧。 ]+$/g, '');
  return s.trim() || q.replace(/[？?。.!！，,、；; ]/g, '').trim();
}
async function extSearch(q, limit = 5) {
  try {
    const sq = extQuery(q);
    const params = new URLSearchParams({
      action: 'query', list: 'search', format: 'json', utf8: '1',
      srsearch: sq, srlimit: String(Math.max(limit * 2, 10)), srprop: 'snippet|titlesnippet', srnamespace: '0'
    });
    const raw = await requestUrl(CFG.ext_api + '?' + params.toString());
    if (!raw) return [];
    const data = JSON.parse(raw);
    const out = [];
    for (const it of (data.query && data.query.search) || []) {
      const title = it.title || '';
      const snip = (it.snippet || it.titlesnippet || '').replace(/<[^>]+>/g, '').replace(/&#160;/g, ' ').replace(/&quot;/g, '"').trim();
      // 标题直接命中核心词的优先；命中正文片段的次之
      const score = title.includes(sq) ? 3 : (snip.includes(sq) ? 2 : 1);
      out.push({
        external: true, title,
        url: 'https://wiki.52poke.com/wiki/' + encodeURIComponent(title),
        snippet: snip.slice(0, 180), sec: '', cat: 'external', score
      });
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, limit);
  } catch (e) { return []; }
}

// ---------- 图谱子图 ----------
const SUB_NODE_CAP = 32;
function qaSubgraph(hits) {
  const g = getGraph();
  const kb = getKb();
  if (!g || !hits || !kb) return null;
  const { nodes, edges } = g;
  const idx = new Map();
  nodes.forEach((n, i) => {
    if (!idx.has(n.id)) idx.set(n.id, []);
    idx.get(n.id).push(i);
  });
  const seedIdx = new Set();
  for (const h of hits) {
    if (idx.has(h.doc)) seedIdx.add(idx.get(h.doc)[0]);
  }
  if (!seedIdx.size) return null;
  const adj = new Map();
  for (const e of edges) {
    if (!adj.has(e.source)) adj.set(e.source, new Set());
    if (!adj.has(e.target)) adj.set(e.target, new Set());
    adj.get(e.source).add(e.target);
    adj.get(e.target).add(e.source);
  }
  let keep = new Set(seedIdx);
  for (const i of seedIdx) {
    if (keep.size < SUB_NODE_CAP) {
      const nb = adj.get(i);
      if (nb) for (const j of nb) keep.add(j);
    }
  }
  const extra = [...keep].filter((i) => !seedIdx.has(i)).sort((a, b) => (adj.get(b) || new Set()).size - (adj.get(a) || new Set()).size);
  keep = new Set(seedIdx);
  for (const i of extra) {
    if (keep.size >= SUB_NODE_CAP) break;
    keep.add(i);
  }
  const sorted = [...keep].sort((a, b) => a - b);
  const remap = new Map(sorted.map((old, nw) => [old, nw]));
  const imgMap = getImgMap();
  const subNodes = [];
  for (const old of sorted) {
    const n = nodes[old];
    const extUrl = 'https://wiki.52poke.com/wiki/' + encodeURIComponent(n.name);
    let local = null;
    if (kb.docs[n.id]) local = 'doc?uid=' + encodeURIComponent(n.id);
    else if (n.cat === 'type') local = 'typeview?name=' + encodeURIComponent(n.name);
    const catImg = n.cat === 'pokemon' ? (imgMap[n.name] || '') : '';
    subNodes.push({
      name: n.name, cat: n.cat,
      image: catImg ? 'img/' + catImg.replace(/^img\//, '') : '',
      seed: seedIdx.has(old),
      url: local || extUrl,
      local: !!local
    });
  }
  const subEdges = [];
  for (const e of edges) {
    if (remap.has(e.source) && remap.has(e.target)) {
      subEdges.push({ s: remap.get(e.source), t: remap.get(e.target), rel: e.rel });
    }
  }
  return { nodes: subNodes, edges: subEdges, source_docs: seedIdx.size };
}

// ---------- DeepSeek 生成 ----------
// 健壮性: 并发上限(信号量) + 超时 + 指数退避重试，避免网络抖动 / 限流导致整问失败
const DS_MAX_CONCURRENCY = 2;   // 同时最多 2 个模型请求(防止批量提问打满限流)
const DS_TIMEOUT = 30000;       // 单次请求超时(ms)
const DS_MAX_RETRY = 3;         // 含首次在内的最多尝试次数
const DS_BASE_DELAY = 800;      // 重试基础退避(ms)，指数增长 800/1600...
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let dsQ = [], dsRun = 0;
function dsAcquire() { return new Promise((res) => { dsQ.push(res); dsPump(); }); }
function dsRelease() { dsRun--; dsPump(); }
function dsPump() {
  while (dsRun < DS_MAX_CONCURRENCY && dsQ.length) { dsRun++; dsQ.shift()(); }
}

function dsFetchOnce(DS, payload) {
  return new Promise((resolve, reject) => {
    const u = new URL(DS.base + '/chat/completions');
    const req = https.request({
      host: u.hostname, port: (u.port || 443), path: u.pathname, method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + DS.api_key }
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(data);
        else reject(new Error('http_' + res.statusCode));
      });
    });
    req.setTimeout(DS_TIMEOUT, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.write(JSON.stringify(payload));
    req.end();
  });
}

async function askDeepSeek(q, context) {
  const DS = CFG.deepseek;
  if (!DS.api_key) return null;
  const payload = {
    model: DS.model,
    messages: [
      { role: 'system', content: '你是宝可梦(神奇宝贝/Pokémon)知识专家。只依据下方【知识片段】回答用户问题，不要编造知识库之外的信息。回答用简体中文，条理清晰；若片段不足以回答，如实说明「知识库中没有相关记载」，可结合片段给出最接近的推断。每个片段以 [编号] 开头标号。回答中引用片段时，在相应句子后标注来源编号，格式如 [1]、[2]，不要编造不存在的编号。重要：输出必须使用纯文本，严禁使用 Markdown、严禁出现 * 号、# 号、` 反引号；需要强调时用引号或【 】，需要列举时用 1. 2. 3. 或 - 短横分隔，不要用星号做项目符号。' },
      { role: 'user', content: '【知识片段】\n' + context + '\n\n【用户问题】' + q }
    ],
    temperature: 0.3,
    max_tokens: 900,
    stream: false
  };
  await dsAcquire();
  try {
    for (let attempt = 0; attempt < DS_MAX_RETRY; attempt++) {
      try {
        const raw = await dsFetchOnce(DS, payload);
        const data = JSON.parse(raw);
        const c = data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content : null;
        if (c) return c;
        return null; // 已成功响应但内容为空，重试无益
      } catch (e) {
        if (attempt < DS_MAX_RETRY - 1) await sleep(DS_BASE_DELAY * Math.pow(2, attempt));
        else return null; // 多次失败(超时/5xx/连接错误)放弃，交给主流程本地降级
      }
    }
  } finally {
    dsRelease();
  }
  return null;
}

// ---------- 文档渲染(md -> html) ----------
function escapeHtml(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function attrEsc(s) { return escapeHtml(s).replace(/"/g, '&quot;'); }

function inlineMd(s) {
  let mdLinks = [];
  const keep = (m) => {
    const tag = '<a href="' + attrEsc(m[2]) + '" target="_blank" rel="noopener">' + escapeHtml(m[1]) + '</a>';
    mdLinks.push(tag);
    return '\x00L' + (mdLinks.length - 1) + '\x00';
  };
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, keep);
  s = s.replace(/(https?:\/\/[^\s<>，。；！？、（）"'】]+)/g, (m) => '<a href="' + attrEsc(m) + '" target="_blank" rel="noopener">' + escapeHtml(m) + '</a>');
  s = s.replace(/\*\*(.+?)\*\*/g, (m, t) => '<strong>' + escapeHtml(t) + '</strong>');
  s = s.replace(/`([^`]+)`/g, (m, t) => '<code>' + escapeHtml(t) + '</code>');
  s = s.replace(/\x00L(\d+)\x00/g, (m, i) => mdLinks[+i] || '');
  return s;
}

function docPage(uid) {
  const kb = getKb();
  if (!kb) return null;
  const d = kb.docs[uid];
  if (!d) return null;
  const meta = kb.metas[uid] || {};
  const tags = [];
  if (meta.ndex) tags.push('图鉴 #' + meta.ndex);
  if (meta.types) tags.push('属性:' + meta.types.join('/'));
  if (meta.category) tags.push('分类:' + String(meta.category));
  if (meta.bst_total) tags.push('种族值总和:' + meta.bst_total);
  const titleCn = { pokemon: '宝可梦', move: '招式', ability: '特性', item: '道具', place: '地点', theme: '主题', type: '属性' };
  // 种族值统计条
  let statHtml = '';
  const b = meta.bst || {};
  if (b && (b.hp !== undefined)) {
    const rows = [];
    for (const [k, lab] of [['hp', 'HP'], ['atk', '攻击'], ['def', '防御'], ['spa', '特攻'], ['spd', '特防'], ['spe', '速度']]) {
      const v = b[k];
      if (typeof v !== 'number') continue;
      const pct = Math.max(2, Math.min(100, Math.round(v / 255 * 100)));
      rows.push('<div class="statrow"><span class="sl">' + lab + '</span><div class="track"><div class="bar" style="width:' + pct + '%"></div></div><span class="sv">' + v + '</span></div>');
    }
    if (rows.length) {
      statHtml = '<div class="statwrap"><h3>种族值' + (meta.bst_total ? ' <span class="st-total">总和 ' + attrEsc(String(meta.bst_total)) + '</span>' : '') + '</h3>' + rows.join('') + '</div>';
    }
  }
  // 图片
  let imgHtml = '';
  if (d.cat === 'pokemon') {
    const img = (getImgMap()[d.title] || '').replace(/^img\//, '');
    if (d.ndexImage) imgHtml = '<img src="' + attrEsc(d.ndexImage) + '" alt="' + attrEsc(d.title) + '" onerror="this.style.display=\'none\'">';
    else if (img) imgHtml = '<img src="img/' + attrEsc(img) + '" alt="' + attrEsc(d.title) + '" onerror="this.style.display=\'none\'">';
  }
  // markdown body(从磁盘读取原始 md)
  let body = '';
  try {
    if (d.rel) body = fs.readFileSync(kbRawPath(d.rel), 'utf8');
  } catch (e) { body = ''; }
  // 极简渲染(标题/列表/段落/参见)
  const lines = body.split(/\r?\n/);
  const out = [];
  let inList = false;
  for (const ln of lines) {
    const s = ln.trim();
    if (!s) { if (inList) { out.push('</ul>'); inList = false; } continue; }
    if (/^#{4}\s/.test(s)) { if (inList) { out.push('</ul>'); inList = false; } out.push('<h4>' + escapeHtml(s.replace(/^#{4}\s*/, '')) + '</h4>'); }
    else if (/^#{3}\s/.test(s)) { if (inList) { out.push('</ul>'); inList = false; } out.push('<h3>' + escapeHtml(s.replace(/^#{3}\s*/, '')) + '</h3>'); }
    else if (/^#{2}\s/.test(s)) { if (inList) { out.push('</ul>'); inList = false; } out.push('<h2>' + escapeHtml(s.replace(/^#{2}\s*/, '')) + '</h2>'); }
    else if (/^#\s/.test(s)) { if (inList) { out.push('</ul>'); inList = false; } out.push('<h1>' + escapeHtml(s.replace(/^#\s*/, '')) + '</h1>'); }
    else if (/^[-*]\s/.test(s)) {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push('<li>' + inlineMd(s.replace(/^[-*]\s/, '')) + '</li>');
    }
    else { if (inList) { out.push('</ul>'); inList = false; } out.push('<p>' + inlineMd(s) + '</p>'); }
  }
  if (inList) out.push('</ul>');
  return {
    uid, title: d.title, cat: d.cat, catCn: titleCn[d.cat] || d.cat || '未知',
    url: d.url || '', tags, statHtml, imgHtml, bodyHtml: out.join('\n'), lex: meta
  };
}

// ---------- 类型聚合 ----------
function typeView(name) {
  const kb = getKb();
  if (!kb) return null;
  const rows = [];
  const imgMap = getImgMap();
  for (const uid of Object.keys(kb.docs)) {
    const d = kb.docs[uid];
    if (d.cat !== 'pokemon') continue;
    const m = kb.metas[uid] || {};
    if ((m.types || []).includes(name)) {
      rows.push({ ndex: m.ndex || '', title: d.title, uid, img: (imgMap[d.title] || '').replace(/^img\//, '') });
    }
  }
  rows.sort((a, b) => (a.ndex.length - b.ndex.length) || a.ndex.localeCompare(b.ndex));
  return { name, rows };
}

// ---------- 招式/特性效果段落补充 ----------
// 命中 move/ability 文档时，把其「招式说明/特性说明/附加效果」等效果段落注入上下文。
// 原因: 效果类小节正文一般不含招式名/特性名(如「剑舞」的说明正文只描述效果)，BM25 检索命中
// 的通常是「名字/拥有者/细节」段落，导致模型"列了拥有者却说不出效果"。
// 此处按文档批量取效果段落，QA 时统一并入上下文，覆盖全部 move/ability 条目。
const EFFECT_SEC = {
  move: ['招式说明', '招式附加效果', '招式效果', '说明', '对战效果'],
  ability: ['特性说明', '特性效果', '对战中', '對戰中', '对战外', '对战效果']
};
const EFFECT_BODY_CAP = 800;      // 单个文档效果段并入上下文的最大字符数
let _effByDoc = null;             // doc uid -> [效果段落 body,...] (懒加载一次)
function effectByDoc() {
  if (_effByDoc) return _effByDoc;
  const kb = getKb();
  _effByDoc = new Map();
  if (!kb) return _effByDoc;
  for (const c of kb.chunks) {
    const doc = kb.docs[c.doc];
    if (!doc) continue;
    const secs = EFFECT_SEC[doc.cat];
    if (!secs || !secs.includes(c.sec)) continue;
    // 去掉小节标题行(第一行即 "招式说明" 等)与 markdown 记号，只保留正文：
    // chunk body 形如 "招式附加效果\n## 招式附加效果\n<正文>"，去掉首行节名后再剥掉 "## " 头，
    // 避免把 Markdown 标题喂给模型/混入本地摘要。
    let body = String(c.body).replace(/^[^\n]*\n/, '').trim();
    body = body.replace(/^#{1,4}\s*/gm, '').trim();
    if (!body) continue;
    let arr = _effByDoc.get(c.doc);
    if (!arr) { arr = []; _effByDoc.set(c.doc, arr); }
    arr.push(body);
  }
  return _effByDoc;
}

// ---------- 问答主流程 ----------
async function qa(q) {
  // 索引未就绪时等待后台预热完成，避免首问同步解析 49.8MB 索引阻塞主进程
  await loadKbAsync();
  const kb = getKb();
  if (!kb) return { answer: '知识库索引缺失，请检查 kb/kb-index.json', sources: [] };
  // 首次问答前确保图谱已加载（后台预热未完成时在此等待，避免同步阻塞主进程）
  await loadGraphAsync();
  const steps = [];
  const nq = cleanQuestion(q);
  let ndex = ndexPick(nq, kb);
  let norm = [];
  let normQ = nq;
  const normR = normalizeEntity(normQ, kb);
  normQ = normR[0]; norm = normR[1];
  if (ndex) {
    const uid = ndex[0];
    normQ = uid.split('::')[1];
    norm.push([q, normQ]);
  }
  const topK = (isEnum(normQ) || COMPARE_RX.test(normQ)) ? 28 : 6;
  // 别名规范化为「名称（招式/特性…）」后，括号后缀会破坏词典最大匹配分词（如「剑舞（招式）」→ 无法切出「剑舞」），
  // 检索前剥离括号内容，仅用名称本身命中倒排；展示层仍用带分类后缀的 normQ
  // 同时剥离问题尾部的属性提问词（威力/PP/效果等）：这类词会放大含"威力"字样多的
  // 宝可梦学习表等无关文档的分数，把目标招式/特性文档挤出 top，导致"列了拥有者却说不出效果"。
  let sq = stripSearchWeak(normQ) || normQ;
  sq = sq.replace(/(?:的|是)?(?:威力|命中率|命中|PP|效果|作用|特性|属性|分类|种族值|进化成|进化)[是为多少几]?\s*$/, '').replace(/[（(][^（）()]{0,12}[）)]/g, '');
  let hits = search(sq, top_k = topK);
  // 兼容: 无命中时用规范名再试（同样剥离括号）
  if (!hits.length && normQ !== sq) hits = search(normQ.replace(/[（(][^（）()]{0,12}[）)]/g, ''), top_k = topK);
  const localOk = localRelevant(normQ, hits);
  let extHits = [];
  if (!localOk) {
    extHits = await extSearch(q);
  }
  // 上下文
  const ctxParts = [];
  const injectedDocs = []; // 已注入效果段的文档（供无模型时本地聚合作答）
  hits.forEach((h, i) => {
    const m = h.meta || {};
    const extra = [];
    if (m.ndex) extra.push('图鉴#' + m.ndex);
    if (m.types) extra.push('属性:' + m.types.join('/'));
    if (m.category) extra.push('分类:' + m.category);
    if (m.abilities) extra.push('特性:' + m.abilities.join('/'));
    if (m.evo && m.evo.length) extra.push('进化链:' + m.evo.map((c) => (Array.isArray(c) ? c.join('→') : String(c))).join('｜'));
    if (m.height) extra.push('身高:' + m.height);
    if (m.weight) extra.push('体重:' + m.weight);
    if (m.catch_rate) extra.push('捕获率:' + m.catch_rate);
    const b2 = m.bst || {};
    if (b2 && typeof b2.hp === 'number') {
      const seg = [];
      for (const [k, lab] of [['hp', 'HP'], ['atk', '攻击'], ['def', '防御'], ['spa', '特攻'], ['spd', '特防'], ['spe', '速度']]) {
        if (typeof b2[k] === 'number') seg.push(lab + ' ' + b2[k]);
      }
      if (m.bst_total) seg.push('总和 ' + m.bst_total);
      if (seg.length) extra.push('种族值:' + seg.join('，'));
    }
    if (m.move_attr) {
      const ma = m.move_attr;
      // 缺失字段输出空串，避免出现字符串 "undefined"
      const mv = (k) => (ma[k] !== undefined && ma[k] !== null ? ma[k] : '');
      extra.push('属性:' + mv('属性') + ' 分类:' + mv('分类') + ' 威力:' + mv('威力') + ' 命中:' + mv('命中') + ' PP:' + mv('pp'));
    }
    const head = '[' + (i + 1) + '] ' + h.title + (extra.length ? '(' + extra.join('/') + ')' : '');
    ctxParts.push(head + '\n' + h.snippet + '\n');
  });
  // 招式/特性效果段落补充：把命中 move/ability 文档的效果说明段落并入上下文（批量，最多补充 2 个不同文档）。
  // 检索会命中「具有该特性的宝可梦/名字/细节」等段落而不含效果描述，此处按文档补齐效果段落。
  // 优先选「题目中点名了核心名」的文档(如「静电的特性」应优先注入静电而非破格)，再按命中分数补足；窗口遍历全部 hits。
  const effMap = effectByDoc();
  if (effMap.size) {
    const injectCands = [];
    for (const h of hits) {
      const parts = h.doc ? effMap.get(h.doc) : null;
      if (!parts || !parts.length) continue;
      injectCands.push({ doc: h.doc, title: h.title, parts });
    }
    const nameHits = (t) => (t || '').split(/[（(]/)[0];
    const named = injectCands.filter((c) => nq.includes(nameHits(c.title)));
    const rest = injectCands.filter((c) => !named.includes(c));
    const order = [...named, ...rest];
    const injected = new Set();
    for (const c of order) {
      if (injected.has(c.doc)) continue;
      injected.add(c.doc);
      if (injected.size >= 2) break;
      const d1 = kb.docs[c.doc] || {};
      const merged = c.parts.join('\n').slice(0, EFFECT_BODY_CAP);
      injectedDocs.push({ doc: c.doc, title: d1.title || c.title, merged });
      ctxParts.push('[' + (ctxParts.length + 1) + '] ' + (d1.title || c.title) + '·效果描述\n' + merged + '\n');
    }
  }
  let context = ctxParts.join('') || '(无命中)';
  // 属性相克类问题：把相克规则表附加进上下文，供模型据此推断弱点/克制（知识库本身无属性页面）
  if (WEAK_RX.test(q)) {
    const tc = getTypechart();
    if (tc && tc['克制']) {
      const lines = ['\n【属性相克规则】(攻击属性→受击属性：克制=2倍伤害；被克制=0.5倍伤害；无效=0伤害)'];
      for (const atk of Object.keys(tc['克制'])) {
        const k = tc['克制'][atk] || [];
        const b = tc['被克制'][atk] || [];
        const z = tc['无效'][atk] || [];
        const seg = [];
        if (k.length) seg.push('克制:' + k.join('/'));
        if (b.length) seg.push('被克制:' + b.join('/'));
        if (z.length) seg.push('无效:' + z.join('/'));
        if (seg.length) lines.push(atk + '→' + seg.join('；'));
      }
      context += lines.join('\n');
    }
  }
  let answer = null;
  if (hits.length && localOk) answer = await askDeepSeek(q, context);
  // 模型不可用（无 key/调用失败）但本地命中且注入了效果段时，直接聚合本地效果段作答，
  // 避免落到"模型未参与作答"的通用兜底——这样即使不配 API key 也能答"招式/特性效果"类问题。
  if (answer === null && hits.length && localOk && injectedDocs.length) {
    const core = (t) => (t || '').split(/[（(]/)[0];
    const mine = injectedDocs.find((d) => nq.includes(core(d.title))) || injectedDocs[0];
    if (mine) {
      const quoted = String(mine.merged).split('\n').map((l) => l.trim()).filter(Boolean);
      answer = '根据本地知识库，「' + core(mine.title) + '」的信息如下：\n\n' +
        quoted.map((l) => '· ' + l).join('\n') +
        '\n\n—— 以上为本地资料摘要，点击下方来源可查看完整文档。';
    }
  }
  const EXT_HUNT = 'https://wiki.52poke.com/index.php?search=';
  if (answer === null) {
    if (extHits.length) {
      const lines = extHits.slice(0, 5).map((h, i) => '[' + (i + 1) + '] ' + h.title + '\n' + h.snippet);
      answer = '本地知识库暂时没有与「' + q + '」直接相关的内容，以下是神奇宝贝百科（52poke）的在线搜索结果：\n\n' + lines.join('\n\n') + '\n\n—— 点击下方在线结果可跳转原文；或换一种问法让本地知识库回答。';
    } else if (!hits.length) {
      answer = '知识库中未检索到与「' + q + '」相关的信息。\n请换个问法试试，例如：喷火龙的种族值 / 皮卡丘的特性。';
      const sg = suggest(q, kb);
      if (sg.length) answer += '\n\n你是不是想问：' + sg.join('、') + '？';
      answer += '\n\n或者直接在神奇宝贝百科中搜索：\n' + EXT_HUNT + encodeURIComponent(q);
    } else {
      const lines = hits.slice(0, 5).map((h, i) => {
        let head = '[' + (i + 1) + '] ' + h.title;
        if ((h.meta || {}).types) head += '（' + h.meta.types.join('/') + '）';
        if (h.sec) head += ' · ' + h.sec;
        return head + '\n' + h.snippet;
      });
      answer = '本地未能确认这个问题（模型未参与作答）。以下是本地检索到的相近片段：\n\n' + lines.join('\n\n') + '\n\n—— 可点击下方来源查看本地文档全文；若仍非所问，可换个更准确的名字再问，\n或直接在神奇宝贝百科中搜索：\n' + EXT_HUNT + encodeURIComponent(q);
    }
  }
  const shownHits = localOk || !extHits.length ? hits : [];
  const sources = shownHits.map((h) => ({
    title: h.title, cat: h.cat, uid: h.doc,
    url: (kb.docs[h.doc] ? 'doc?uid=' + encodeURIComponent(h.doc) : h.url) || '',
    local: !!kb.docs[h.doc],
    sec: h.sec, score: h.score, snippet: h.snippet
  })).concat(extHits);
  const graph = qaSubgraph(shownHits.length ? shownHits : hits);
  return {
    answer, sources, total: sources.length,
    normalized: norm.map(([a, c]) => ({ from: a, to: c })),
    fallback: !!extHits.length,
    suggestions: (!shownHits.length && !extHits.length) ? suggest(q, kb) : [],
    graph: graph, query: normQ
  };
}

function suggest(q, kb) {
  const cands = new Map();
  const g = getGraph();
  if (g) {
    for (const n of g.nodes) {
      const nm = n.name || '';
      if (nm.length >= 2 && q.includes(nm)) cands.set(nm, 1);
    }
  }
  const aliases = getAliases();
  for (const [a, c] of Object.entries(aliases)) {
    if (a.length >= 2 && q.includes(a)) cands.set(c, 1);
  }
  return [...cands.keys()].sort((a, b) => b.length - a.length).slice(0, 4);
}

module.exports = { qa, search, extSearch, docPage, typeView, getGraph, loadGraphAsync, loadKbAsync, stats, saveGraph };

function stats() {
  const kb = getKb();
  const g = getGraph();
  if (!kb) return { ok: false };
  return {
    ok: true, docs: Object.keys(kb.docs).length, chunks: kb.chunks.length,
    graph: g && g.stats ? g.stats : { nodes: kb.chunks.length, edges: 0, docs: 0 }
  };
}