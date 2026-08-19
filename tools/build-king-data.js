// 生成 king-data.js / king-npcs.json（内置天王策略数据 + 精灵图映射 + 天王列表）
// 用法：node tools/build-king-data.js
// 数据源：../python/PokeKING/pokeking_kings.json（策略） + pokemon_map.json（图） + pokeking_data.json（天王列表）
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.resolve(__dirname, '..', '..', 'python', 'PokeKING');

function load(name) {
  return JSON.parse(fs.readFileSync(path.join(SRC, name), 'utf8'));
}

const kingsRaw = load('pokeking_kings.json');
const mapRaw = load('pokemon_map.json');
const dataRaw = load('pokeking_data.json');

const AREA_ORDER = { '关都': 0, '城都': 1, '丰缘': 2, '神奥': 3, '合众': 4 };
const AREA_FIX = { '成都': '城都', '丰源': '丰缘' };
// 地区代表性标志图（官方立绘，下载自 PokeAPI，存于 images/area/）
const AREA_IMG = {
  '关都': 'images/area/kanto.png',
  '城都': 'images/area/johto.png',
  '丰缘': 'images/area/hoenn.png',
  '神奥': 'images/area/sinnoh.png',
  '合众': 'images/area/unova.png'
};
// 天王人物头像（训练家立绘，下载自 Pokémon Showdown sprites/trainers，存于 images/king/；重复角色复用同一张）
const KING_IMG = {
  '科拿': 'images/king/lorelei-gen3.png', '希巴': 'images/king/bruno.png', '菊子': 'images/king/agatha-gen3.png',
  '渡': 'images/king/lance.png', '小茂': 'images/king/blue-gen3.png',
  '一树': 'images/king/will.png', '阿桔': 'images/king/koga.png', '席巴': 'images/king/bruno.png',
  '梨花': 'images/king/karen.png', '阿渡': 'images/king/lance.png',
  '花月': 'images/king/sidney.png', '芙蓉': 'images/king/phoebe-gen3.png', '波妮': 'images/king/glacia.png',
  '源治': 'images/king/drake-gen3.png', '米可利': 'images/king/wallace.png',
  '式美': 'images/king/shauntal.png', '基玛': 'images/king/grimsley.png', '卡特莉亚': 'images/king/caitlin.png',
  '练武': 'images/king/marshal.png', '阿迪克': 'images/king/alder.png',
  '阿柳': 'images/king/aaron.png', '菊野': 'images/king/bertha.png', '奥巴': 'images/king/flint.png',
  '五洋': 'images/king/lucian.png', '希罗娜': 'images/king/cynthia-gen4.png'
};

// 过滤“其他”地区（南瓜王 / 赤红无有效策略），地区名规范化，统一排序。
const kings = (kingsRaw || [])
  .filter((k) => k && k.areaCode && k.areaCode !== 'OTHER')
  .map((k) => {
    const monsters = (k.monsters || []).map((m) => ({
      monsterId: m.monsterId,
      label: m.label || '',
      hasStrategy: !!m.hasStrategy,
      info: m.info || {},
      strategy: m.strategy || {},
      img: m.img || mapRaw[m.label] || ''
    }));
    // 天王标志图：优先人物头像，兜底该天王第一只有本地图的招牌精灵
    const kingImg = (monsters.find((m) => m.img) || {}).img || '';
    return {
      id: k.id,
      name: k.name,
      areaCode: k.areaCode,
      areaName: AREA_FIX[k.areaName] || k.areaName || '',
      img: KING_IMG[k.name] || kingImg,
      lineups: k.lineups || [],
      monsters
    };
  })
  .sort((a, b) => (AREA_ORDER[a.areaName] ?? 99) - (AREA_ORDER[b.areaName] ?? 99) || a.id - b.id);

const regions = [...new Set(kings.map((k) => k.areaName))]
  .filter(Boolean)
  .sort((a, b) => (AREA_ORDER[a] ?? 99) - (AREA_ORDER[b] ?? 99))
  .map((name) => ({ id: name, name, img: AREA_IMG[name] || '' }));

const out = `// 天王应对策略数据（内置数据，离线可用）
// 来源：python/PokeKING/pokeking_kings.json；由 tools/build-king-data.js 生成，请勿手改。
window.KING_REGIONS = ${JSON.stringify(regions, null, 2)};

window.KING_DATA = ${JSON.stringify(kings, null, 2)};
`;
fs.writeFileSync(path.join(ROOT, 'king-data.js'), out, 'utf8');

// 天王列表（在线更新爬虫使用）：裁剪后的 npcs
const npcs = (dataRaw.npcs || [])
  .map((n) => {
    const d = n.detail || {};
    return { id: n.id, name: n.name || '', areaCode: d.areaCode || n.areaCode, areaName: d.areaName || n.areaName };
  })
  .filter((n) => n.areaCode && n.areaCode !== 'OTHER');
fs.writeFileSync(path.join(ROOT, 'king-npcs.json'), JSON.stringify(npcs, null, 2), 'utf8');

// 精灵名 → 本地图 映射（在线更新爬虫为新抓取的精灵补图）
fs.writeFileSync(path.join(ROOT, 'king-img-map.json'), JSON.stringify(mapRaw, null, 2), 'utf8');

const monsterCount = kings.reduce((n, k) => n + (k.monsters || []).length, 0);
console.log('OK king-data.js：%d 位天王 / %d 个地区 / %d 条精灵策略', kings.length, regions.length, monsterCount);
console.log('OK king-npcs.json：%d 个天王（在线更新用）', npcs.length);