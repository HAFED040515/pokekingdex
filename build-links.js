// 图谱连接器：从 kb/raw（52poke 官网快照）提取关联，为孤立节点(尤其 ability)创建连接
// 用法：node build-links.js --dry  先在干跑模式看统计；去掉 --dry 才写回 graph.json
const fs = require('fs');
const path = require('path');

const DRY = process.argv.includes('--dry');
const g = JSON.parse(fs.readFileSync(path.join(__dirname, 'kb', 'graph.json'), 'utf8'));
const nodes = g.nodes, edges = g.edges;
const RAW = path.join(__dirname, 'kb', 'raw');

// name -> index（精确匹配用）
const nameIdx = new Map();
nodes.forEach((n, i) => { const k = String(n.name).trim(); if (!nameIdx.has(k)) nameIdx.set(k, i); });
function findNode(name) {
  const k = String(name || '').trim();
  return nameIdx.has(k) ? nameIdx.get(k) : -1;
}
// 去掉全角/半角括号注释，只返回核心名
function coreName(s) {
  return String(s || '').replace(/[（(].*?[）)]/g, '').trim();
}
// 读取 raw 文档并规范化行尾（raw 文件为 CRLF，统一转 LF 便于正则）
function readDoc(p) {
  return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
}
// ability 名称匹配：裸名 → 先试原名，再试带「（特性）」后缀
function findAbility(name) {
  const k = String(name || '').trim();
  const i1 = findNode(k);
  if (i1 >= 0) return i1;
  return findNode(k + '（特性）');
}

const newEdges = [];        // 记录 (rel, fromName, fromCat, toName, toCat) 供统计
const seen = new Set();     // 已有边去重 key: from|to|rel（双向去重）
edges.forEach((e) => {
  seen.add(e.source + '|' + e.target + '|' + e.rel);
  seen.add(e.target + '|' + e.source + '|' + e.rel);
});
const added = new Set();

function addEdge(fromIdx, rel, toIdx) {
  if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
  const key = fromIdx + '|' + toIdx + '|' + rel;
  if (seen.has(key) || added.has(key)) return;
  added.add(key);
  newEdges.push({ rel, from: nodes[fromIdx].name, fromCat: nodes[fromIdx].cat, to: nodes[toIdx].name, toCat: nodes[toIdx].cat });
}

// ---------- 来源1：pokemon 文档基本信息「特性：X／Y」→ pokemon --特性--> ability ----------
let s1 = 0;
{
  const dir = path.join(RAW, 'pokemon');
  for (const f of fs.readdirSync(dir)) {
    const uid = decodeURIComponent(f.replace(/\.md$/, ''));
    const pIdx = findNode(uid);
    if (pIdx < 0) continue;
    const t = readDoc(path.join(dir, f));
    const m = t.match(/^\s*-\s*特性[:：]\s*(.+)$/m);
    if (m && m[1]) {
      for (const raw of m[1].split(/[／/]/)) {
        const aIdx = findAbility(raw);
        if (aIdx < 0) continue;
        addEdge(pIdx, '特性', aIdx); s1++;
      }
    }
  }
}

// ---------- 来源2：ability 文档「具有该特性的宝可梦」→ ability --特性--> pokemon ----------
let s2 = 0;
{
  const dir = path.join(RAW, 'ability');
  for (const f of fs.readdirSync(dir)) {
    const uid = decodeURIComponent(f.replace(/\.md$/, ''));
    const aIdx = findNode(uid);
    if (aIdx < 0) continue;
    const t = readDoc(path.join(dir, f));
    const sec = t.match(/##\s*具有该特性的宝可梦\n([\s\S]*?)(?=\n##\s|\n#\s|$)/);
    if (!sec) continue;
    for (const line of sec[1].split('\n')) {
      // 行格式如「- 皮卡丘（＃025）：静电／避雷针」，编号用全角＃；lookahead 匹配括号+编号或括号+冒号或直接冒号
      const m = line.match(/^\s*-\s*(.+?)(?=[（(][#＃]?\d|[（(][^）)]*[）)]\s*[:：]|[:：])/);
      if (!m) continue;
      const pIdx = findNode(coreName(m[1]));
      if (pIdx < 0) continue;
      addEdge(aIdx, '特性', pIdx); s2++;
    }
  }
}

// ---------- 来源3：ability 文档「参见」→ ability --相关--> ability ----------
let s3 = 0;
{
  const dir = path.join(RAW, 'ability');
  for (const f of fs.readdirSync(dir)) {
    const uid = decodeURIComponent(f.replace(/\.md$/, ''));
    const aIdx = findNode(uid);
    if (aIdx < 0) continue;
    const t = readDoc(path.join(dir, f));
    const sec = t.match(/##\s*(参见|參考)\n([\s\S]*?)(?=\n##\s|\n#\s|$)/);
    if (!sec) continue;
    for (const line of sec[2].split('\n')) {
      const m = line.match(/^\s*[*-]\s*(.+)$/);
      if (!m) continue;
      const name = m[1].trim();
      // 名称可能带「（特性）」后缀，如「火焰之躯（特性）」；先试完整名，失败再去后缀
      let toIdx = findNode(name);
      if (toIdx < 0) toIdx = findNode(name.replace(/[（(].*?[）)]/g, '').trim());
      if (toIdx < 0) continue;
      addEdge(aIdx, '相关', toIdx); s3++;
    }
  }
}

// ---------- 来源4：move 文档「可以学会该招式的宝可梦」→ move --招式--> pokemon ----------
let s4 = 0;
{
  const dir = path.join(RAW, 'move');
  for (const f of fs.readdirSync(dir)) {
    const uid = decodeURIComponent(f.replace(/\.md$/, ''));
    const mIdx = findNode(uid);
    if (mIdx < 0) continue;
    const t = readDoc(path.join(dir, f));
    const sec = t.match(/##\s*可以学会该招式的宝可梦\n([\s\S]*?)(?=\n##\s|\n#\s|$)/);
    if (!sec) continue;
    for (const line of sec[1].split('\n')) {
      // 行格式如「- 皮卡丘（＃025）：电　习得等级：26」
      const m = line.match(/^\s*-\s*(.+?)(?=[（(][#＃]?\d|[（(][^）)]*[）)]\s*[:：]|[:：])/);
      if (!m) continue;
      const pIdx = findNode(coreName(m[1]));
      if (pIdx < 0) continue;
      addEdge(mIdx, '招式', pIdx); s4++;
    }
  }
}

// ---------- 繁→简字符表（覆盖宝可梦/地点/物品常用字，源自 python 端 build_graph.py） ----------
const T2S = { '電': '电', '格鬥': '格斗', '飛行': '飞行', '蟲': '虫', '幽靈': '幽灵', '龍': '龙', '惡': '恶', '鋼': '钢' };
const T2S_CHARS = {
  鎮: '镇', 奧: '奥', 緣: '缘', 灣: '湾', 島: '岛', 縣: '县', 區: '区', 裡: '里', 無: '无', 動: '动',
  愛: '爱', 華: '华', 藍: '蓝', 爾: '尔', 亞: '亚', 瑪: '玛', 潔: '洁', 夢: '梦', 巖: '岩', 峽: '峡',
  彎: '弯', 鬱: '郁', 葉: '叶', 風: '风', 雲: '云', 門: '门', 園: '园', 館: '馆', 橋: '桥', 濱: '滨',
  關: '关', 錦: '锦', 鈴: '铃', 鈕: '钮', 鐘: '钟', 條: '条', 線: '线', 號: '号', 質: '质', 環: '环',
  競: '竞', 場: '场', 噴: '喷', 壺: '壶', 淺: '浅', 淵: '渊', 溪: '溪', 溝: '沟', 沼: '沼', 澤: '泽',
  濕: '湿', 邊: '边', 脈: '脉', 陸: '陆', 峯: '峰', 鐵: '铁', 鋼: '钢', 銀: '银', 銅: '铜', 鉛: '铅',
  錫: '锡', 鋅: '锌', 鎖: '锁', 鏈: '链', 鍵: '键', 覽: '览', 網: '网', 經: '经', 營: '营', 務: '务',
  費: '费', 買: '买', 賣: '卖', 貨: '货', 幣: '币', 財: '财', 產: '产', 獎: '奖', 賞: '赏', 禮: '礼',
  親: '亲', 麗: '丽', 飾: '饰', 繪: '绘', 製: '制', 態: '态', 勢: '势', 處: '处', 術: '术', 驅: '驱',
  護: '护', 跡: '迹', 記: '记', 認: '认', 證: '证', 請: '请', 講: '讲', 詩: '诗', 語: '语', 調: '调',
  議: '议', 譯: '译', 讓: '让', 讀: '读', 課: '课', 謝: '谢', 譽: '誉', 譚: '谭', 變: '变', 讚: '赞',
  貝: '贝', 貴: '贵', 賓: '宾', 貧: '贫', 負: '负', 貼: '贴', 貫: '贯', 贏: '赢', 購: '购', 賭: '赌',
  賺: '赚', 贈: '赠', 運: '运', 遠: '远', 適: '适', 遷: '迁', 遺: '遗', 選: '选', 邏: '逻', 鄉: '乡',
  郵: '邮', 銷: '销', 鋤: '锄', 鋪: '铺', 錄: '录', 錢: '钱', 錯: '错', 鑰: '钥', 閃: '闪', 間: '间',
  閉: '闭', 隊: '队', 階: '阶', 隨: '随', 雜: '杂', 雖: '虽', 雞: '鸡', 難: '难', 靈: '灵', 頭: '头',
  題: '题', 額: '额', 願: '愿', 類: '类', 顯: '显', 驗: '验', 驚: '惊', 體: '体', 鳥: '鸟', 點: '点',
  機: '机', 寶: '宝', 學: '学', 對: '对', 樂: '乐', 羅: '罗', 鷗: '鸥', 長: '长', 塵: '尘', 蘋: '苹',
  溫: '温', 顫: '颤', 蠑: '蝾', 龜: '龟', 豐: '丰', 歐: '欧', 鎧: '铠', 飛: '飞', 劍: '剑', 槍: '枪',
  藥: '药', 鹽: '盐', 麵: '面', 餅: '饼', 魚: '鱼', 蝦: '虾', 參: '参', 爐: '炉', 錘: '锤', 鑿: '凿',
  鋸: '锯', 針: '针', 繩: '绳', 綢: '绸', 緞: '缎', 絨: '绒', 氈: '毡', 鬥: '斗', 戰: '战', 爭: '争',
  勝: '胜', 敗: '败', 壓: '压', 擊: '击', 棄: '弃',
  // 补充：宝可梦对战中常见繁字
  獸: '兽', 蠍: '蝎', 鯊: '鲨', 斬: '斩', 衝: '冲', 開: '开', 種: '种', 覺: '觉', 奪: '夺', 卻: '却',
  續: '续', 裝: '装', 纏: '缠', 繞: '绕', 練: '练', 誘: '诱', 繼: '继', 說: '说', 偽: '伪', 傳: '传',
  傷: '伤', 損: '损', 壽: '寿', 顏: '颜', 頂: '顶', 頁: '页', 顆: '颗', 顧: '顾', 飄: '飘', 馬: '马',
  驕: '骄', 騙: '骗', 騷: '骚', 騎: '骑', 髮: '发', 鬆: '松', 鬧: '闹', 魯: '鲁', 鮮: '鲜', 鯉: '鲤',
  鯨: '鲸', 鱷: '鳄', 鳴: '鸣', 鷹: '鹰', 鶴: '鹤', 鳩: '鸠', 鸚: '鹦', 鰭: '鳍', 蒼: '苍', 現: '现',
  視: '视', 聲: '声', 聽: '听', 將: '将', 帥: '帅', 師: '师', 帶: '带', 臺: '台', 麼: '么', 鳴: '鸣',
  燈: '灯', 灣: '湾', 淺: '浅', 絲: '丝', 紙: '纸', 純: '纯', 納: '纳', 級: '级', 紅: '红', 綠: '绿',
  絕: '绝', 統: '统', 紋: '纹', 維: '维', 羅: '罗', 習: '习', 聯: '联', 肅: '肃', 舉: '举', 舊: '旧',
};
function t2s(s) { return String(s || '').split('').map((ch) => T2S_CHARS[ch] || T2S[ch] || ch).join(''); }

// ---------- 来源5：item 文档中的宝可梦关联（「野生宝可梦携带」/「与宝可梦关联的内容」） ----------
let s5 = 0;
{
  const dir = path.join(RAW, 'item');
  const liPattern = (extract) => /^\s*[*-]\s*(.+)$/m;
  for (const f of fs.readdirSync(dir)) {
    const uid = decodeURIComponent(f.replace(/\.md$/, ''));
    const iIdx = findNode(uid);
    if (iIdx < 0) continue;
    const t = readDoc(path.join(dir, f));
    // 5a：携带该物品的野生宝可梦，行如「- 风铃铃（＃358） 携带」
    const lines = t.split('\n');
    for (const line of lines) {
      const m = line.match(/^\s*[-*]\s*(.+?)[（(][#＃]?\d+[）)]\s*携带/);
      if (m) {
        const pIdx = findNode(t2s(coreName(m[1])));
        if (pIdx >= 0) { addEdge(iIdx, '相关', pIdx); s5++; }
      }
    }
    // 5b：明示「与宝可梦关联的内容」章节的 * 列表
    const sec = t.match(/##\s*与宝可梦关联的内容\n([\s\S]*?)(?=\n##\s|\n#\s|$)/);
    if (sec) {
      for (const line of sec[1].split('\n')) {
        const m = line.match(liPattern());
        if (!m) continue;
        // 组合名如「急冻鸟＆闪电鸟＆火焰鸟」「袋兽/超级袋兽」拆开逐个匹配
        for (const part of m[1].split(/[&＆／/]/)) {
          const pIdx = findNode(coreName(part));
          if (pIdx >= 0) { addEdge(iIdx, '相关', pIdx); s5++; }
        }
      }
    }
  }
}

// ---------- 来源6：place 文档「訓練家」章节中的宝可梦（繁体，需 t2s） ----------
// place 文件名可能是繁体（与 graph 简体节点名不一致），用 t2s 兜底查找
function findPlace(uid) {
  let i = findNode(uid);
  if (i < 0) i = findNode(t2s(uid));
  return i;
}
let s6 = 0;
{
  const dir = path.join(RAW, 'place');
  for (const f of fs.readdirSync(dir)) {
    const uid = decodeURIComponent(f.replace(/\.md$/, ''));
    const plIdx = findPlace(uid);
    if (plIdx < 0) continue;
    const t = readDoc(path.join(dir, f));
    const sec = t.match(/##\s*訓練家\n([\s\S]*?)(?=\n##\s|\n#\s|$)/);
    if (!sec) continue;
    for (const line of sec[1].split('\n')) {
      // 行如「训练家：沙基拉斯 Lv.30+；…」或「魯德格（PBR）@場地：吞食獸 Lv.30+；…」
      const m = line.match(/[:：]([^:：;；,，\s][^:：;；,，]*?)\s*Lv\./);
      if (!m) continue;
      const pIdx = findNode(t2s(coreName(m[1])));
      if (pIdx >= 0) { addEdge(plIdx, '相关', pIdx); s6++; }
    }
  }
}

// ---------- 来源7：place 文档「宝可梦」章节（出现宝可梦列表） ----------
let s7 = 0;
{
  const dir = path.join(RAW, 'place');
  for (const f of fs.readdirSync(dir)) {
    const uid = decodeURIComponent(f.replace(/\.md$/, ''));
    const plIdx = findPlace(uid);
    if (plIdx < 0) continue;
    const t = readDoc(path.join(dir, f));
    const sec = t.match(/##\s*宝可梦\n([\s\S]*?)(?=\n##\s|\n#\s|$)/);
    if (!sec) continue;
    for (const line of sec[1].split('\n')) {
      // 行如「- 三蜜蜂（♂）　Lv.30、区域A…」
      const m = line.match(/^\s*[-*]\s*([^\s（(]*)/);
      if (!m || !m[1]) continue;
      const pIdx = findNode(t2s(m[1]));
      if (pIdx >= 0) { addEdge(plIdx, '相关', pIdx); s7++; }
    }
  }
}

// ---------- 来源8：place 文档正文中的宝可梦名扫描（散文/章节提及） ----------
let s8 = 0;
{
  const dir = path.join(RAW, 'place');
  // 预构建宝可梦名清单（长度≥2，避免单字误命中）
  const pNames = nodes.filter((n) => n.cat === 'pokemon' && n.name.length >= 2).map((n) => n.name);
  for (const f of fs.readdirSync(dir)) {
    const uid = decodeURIComponent(f.replace(/\.md$/, ''));
    const plIdx = findPlace(uid);
    if (plIdx < 0) continue;
    const t = readDoc(path.join(dir, f));
    for (const nm of pNames) {
      // 只扫正文（跳过「## 名字」后的多语言字段，减少噪音）——直接全文档扫，靠去重
      if (t.includes(nm)) {
        const pIdx = findNode(nm);
        if (pIdx >= 0) { addEdge(plIdx, '相关', pIdx); s8++; }
      }
    }
  }
}

// ---------- 来源9：item 文档正文中的宝可梦名扫描 ----------
let s9 = 0;
{
  const dir = path.join(RAW, 'item');
  const pNames = nodes.filter((n) => n.cat === 'pokemon' && n.name.length >= 2).map((n) => n.name);
  for (const f of fs.readdirSync(dir)) {
    const uid = decodeURIComponent(f.replace(/\.md$/, ''));
    if (findNode(uid) < 0) continue;
    const t = readDoc(path.join(dir, f));
    for (const nm of pNames) {
      if (t.includes(nm)) {
        const pIdx = findNode(nm);
        if (pIdx >= 0) { addEdge(findNode(uid), '相关', pIdx); s9++; }
      }
    }
  }
}

// ---------- 统计 ----------
const byRel = {};
newEdges.forEach((e) => { byRel[e.rel] = (byRel[e.rel] || 0) + 1; });
console.log('=== 新增边统计 ===');
console.log('来源1 pokemon→ability 特性:', s1, '实际新增:', newEdges.filter(e => e.rel === '特性').length);
console.log('来源2 ability→pokemon 特性:', s2);
console.log('来源3 ability→ability 相关:', s3);
console.log('来源4 move→pokemon 招式:', s4);
console.log('来源5 item→pokemon 相关:', s5);
console.log('来源6 place→pokemon 相关:', s6);
console.log('来源7 place宝可梦章节 相关:', s7);
console.log('来源8 place正文扫描 相关:', s8);
console.log('来源9 item正文扫描 相关:', s9);
console.log('byRel:', JSON.stringify(byRel));
console.log('总新增:', newEdges.length, '(去重后)');
console.log('原边:', edges.length, '→ 目标:', edges.length + newEdges.length);

// 孤立点改善
const degNow = new Array(nodes.length).fill(0);
edges.forEach((e) => { degNow[e.source]++; degNow[e.target]++; });
const isoNow = nodes.map((n, i) => i).filter((i) => !degNow[i]);
const isoImproved = isoNow.filter((i) => newEdges.some((e) => {
  const nm = nameIdx.get(nodes[i].name);
  return e.from === nodes[nm === undefined ? -1 : nm].name || e.to === nodes[i].name;
})).length; // 简单近似：按名称
console.log('原孤立点:', isoNow.length, '（cat分布:', JSON.stringify(isoNow.reduce((o, i) => { o[nodes[i].cat] = (o[nodes[i].cat] || 0) + 1; return o; }, {})), '）');

if (!DRY) {
  g.edges = edges.concat(newEdges.map((e) => ({ source: idxOf(e.from), target: idxOf(e.to), rel: e.rel })));
  function idxOf(name) { const i = nameIdx.get(name); return i === undefined ? -2 : i; }
  g.edges = g.edges.filter((e) => e.source >= 0 && e.target >= 0);
  g.stats = { nodes: g.nodes.length, edges: g.edges.length };
  const tmp = path.join(__dirname, 'kb', 'graph.json') + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(g), 'utf8');
  fs.renameSync(tmp, path.join(__dirname, 'kb', 'graph.json'));
  console.log('已写回 kb/graph.json');
} else {
  console.log('（干跑模式，未写回）');
}

// 干跑模式下直接打印 newEdges 中的孤立点连接示例
if (DRY) {
  const isoSet = new Set(isoNow);
  const hits = newEdges.filter((e) => isoSet.has(nameIdx.get(e.from)) || isoSet.has(nameIdx.get(e.to)));
  console.log('涉及孤立点的新连接数:', hits.length);
  console.log(hits.slice(0, 30).map((e) => '[' + e.fromCat + ']' + e.from + ' --' + e.rel + '--> ' + e.to).join('\n'));
}