// 基础清单数据：捕捉顺序表中的 277 只精灵（管理与导出工具基于此清单）。
let seed = Array.isArray(window.POKEMON_DATA) ? window.POKEMON_DATA : [];

// 完整全图鉴数据：602 只精灵，赤红图鉴列表以它为主体（同步合并管理覆盖与基础清单修改）。
const allSeed = Array.isArray(window.ALL_POKEMON_DATA) ? window.ALL_POKEMON_DATA : seed;

// ---- 数据管理（新增 / 修改）：仅管理员可用 ----
const OVERRIDE_KEY = 'pokemon-overrides';
// 管理模式密码：默认 clearlove777，如需修改请直接编辑此处（README 中同步说明）。
const ADMIN_PASSWORD = 'clearlove777';
// 地区按世代顺序排列：关都 → 城都 → 丰缘 → 神奥 → 合众。
const REGION_ORDER = { '关都': 0, '城都': 1, '丰缘': 2, '神奥': 3, '合众': 4 };
let adminUnlocked = sessionStorage.getItem('pokemon-admin') === '1';
// 主界面生效列表：原清单 + 管理新增/修改，构建时按地区世代序、道路编号升序排好。
let list = buildMainList();

function loadOverrides() {
  try { return JSON.parse(localStorage.getItem(OVERRIDE_KEY) || '{}'); } catch (err) { return {}; }
}
function saveOverrides(map) {
  localStorage.setItem(OVERRIDE_KEY, JSON.stringify(map));
}
// 从地点文本提取第一个数字作为道路编号；无数字（森林/洞穴等非具体道路）视为无穷大。
function locationNumber(location) {
  const m = String(location || '').match(/\d+/);
  return m ? Number(m[0]) : Infinity;
}
// 主界面排序：地区按世代顺序；地区内先按道路编号从小到大，非具体道路排在该地区最后。
function compareMain(a, b) {
  const ra = REGION_ORDER[a.region] ?? 99;
  const rb = REGION_ORDER[b.region] ?? 99;
  if (ra !== rb) return ra - rb;
  const la = locationNumber(a.location);
  const lb = locationNumber(b.location);
  const aRoad = la !== Infinity;
  const bRoad = lb !== Infinity;
  if (aRoad !== bRoad) return aRoad ? -1 : 1;
  if (la !== lb) return la - lb;
  return String(a.location || '').localeCompare(String(b.location || ''), 'zh');
}
// 生效列表 = 原清单（剔除管理删除的条目）+ 管理新增/修改（同编号覆盖），并统一排序。
function buildMainList() {
  const overrides = loadOverrides();
  const removed = new Set(overrides.__removed || []);
  const map = new Map(seed.filter((p) => !removed.has(p.id)).map((p) => [p.id, p]));
  Object.entries(overrides).forEach(([key, p]) => {
    if (key === '__removed' || !p || !p.id) return;
    map.set(p.id, { ...(map.get(p.id) || {}), ...p });
  });
  return [...map.values()].sort(compareMain);
}
// 保存一条新增/修改记录后重建生效列表；prevId 与原编号不同时视为修改编号（原条目移除）。
function applyOverride(entry, prevId) {
  const id = normId(entry.id);
  const overrides = loadOverrides();
  if (prevId && prevId !== id) {
    if (seed.some((p) => p.id === prevId)) {
      overrides.__removed = overrides.__removed || [];
      if (!overrides.__removed.includes(prevId)) overrides.__removed.push(prevId);
    } else {
      delete overrides[prevId];
    }
  }
  overrides[id] = {
    id,
    name: String(entry.name || '').trim(),
    region: String(entry.region || '').trim(),
    location: String(entry.location || '').trim(),
    obtain: String(entry.obtain || '').trim(),
  };
  saveOverrides(overrides);
  saveState(); // 覆盖数据同步到桌面端数据文件
  list = buildMainList();
}

// 生成数据源文件内容（包含管理新增/修改/删除后的完整生效数据）。
function buildDataFileContent() {
  const body = JSON.stringify(
    list.map((p) => ({ id: p.id, name: p.name, region: p.region, location: p.location, obtain: p.obtain })),
    null,
    4
  );
  return `window.POKEMON_DATA = ${body};\n`;
}

// 将数据持久化到文件：桌面版写入源文件（开发模式直写项目目录，打包模式弹窗选位置），浏览器导出下载。
async function persistToFile() {
  const content = buildDataFileContent();
  if (window.dexAPI) {
    try {
      const res = await window.dexAPI.saveDataFile({ fileName: 'pokemon-data.js', content });
      if (res && res.ok) {
        alert(`已永久保存到文件：${res.filePath}`);
        // 开发版已直写项目源文件，覆盖缓存是冗余的，直接清除；
        // 打包版保存到用户数据目录，保留覆盖缓存（同在 userData 下，重启后修改仍生效）。
        if (res.mode === 'direct') {
          // file 内容 = 当前生效数据，回流为内存数据源后清除覆盖缓存，保证界面与文件一致。
          seed = list.map((p) => ({ id: p.id, name: p.name, region: p.region, location: p.location, obtain: p.obtain }));
          localStorage.removeItem(OVERRIDE_KEY);
          list = buildMainList();
          saveState(); // 数据文件中的覆盖信息同步清空
          render();
          if (secondaryViewRendered) renderSecondary(); // 数据回流后全图鉴同步刷新
        }
        return true;
      }
      if (res && res.canceled) { alert('已取消保存，改动仍保留在本地（浏览器存储中）。'); return false; }
      alert('保存失败：' + (res && res.error) + '\n改动仍保留在本地（浏览器存储中）。');
      return false;
    } catch (err) {
      alert('保存失败：' + err + '\n改动仍保留在本地（浏览器存储中）。');
      return false;
    }
  } else {
    // 浏览器 / PWA：生成文件供下载，替换项目中同名源文件即可永久生效。
    const blob = new Blob([content], { type: 'text/javascript;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'pokemon-data.js';
    a.click();
    URL.revokeObjectURL(a.href);
    alert('已导出 pokemon-data.js。请将文件放回项目根目录替换原文件，即可永久保存。');
    return true;
  }
}

const SAVE_KEY = 'pokemon-state';
// 顶层存储解析必须兜底：localStorage 内容损坏/部分浏览器禁用时，若直接 JSON.parse 抛错会导致整个应用白屏。
function safeParseJson(s, fallback) { try { return JSON.parse(s); } catch (err) { return fallback; } }
const savedState = safeParseJson(localStorage.getItem(SAVE_KEY) || 'null', null);
const oldCaught = safeParseJson(localStorage.getItem('pokemon-caught') || '[]', []);

// 全局收集状态：已获得列表。
let state = savedState || { caught: oldCaught };
// 赤红内「初始宝可梦」子标签默认显示"未获得"：新账号时等同全部宝可梦，被确认后即从列表消失。
let activeFilter = 'uncaught';
let query = '';
// 赤红内「全图鉴」子标签状态：类型 / 地区筛选 + 搜索（纯浏览，无捕获状态）。
let secTypeFilter = '';
let secRegionFilter = '';
let secQuery = '';
let secondaryViewRendered = false;

const $ = (selector) => document.querySelector(selector);

// 保存进度（已确认列表 + 管理覆盖数据）：同时写入 localStorage 与桌面端数据文件（双写兜底，
// 保证便携版关闭重开、甚至本地存储被清除时数据仍能从 userData/pokemon-data.json 恢复）。
function saveState() {
  localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  if (window.dexAPI) {
    try {
      window.dexAPI.writeData({ caught: state.caught || [], overrides: loadOverrides() }).catch(() => {});
    } catch (err) { /* 忽略写文件失败（浏览器无此接口 / 磁盘异常） */ }
  }
}

function getCaught() {
  return new Set(state.caught || []);
}

// ---- 赤红图鉴数据同步 ----
// 赤红图鉴完整生效列表 = 完整全图鉴源数据（602 只，剔除管理删除的）
//   + 管理新增/修改（同编号覆盖、新编号追加）
//   + 基础清单生效数据覆盖（名称/地区/地点/编号与修改同步一致；获得方式仅“进化”同步，避免普通获得方式干扰图鉴卡片展示）。
function resolveAllPokedex() {
  const overrides = loadOverrides();
  const removed = new Set(overrides.__removed || []);
  const map = new Map(allSeed.filter((p) => !removed.has(p.id)).map((p) => [p.id, p]));
  buildMainList().forEach((p) => {
    const base = map.get(p.id);
    const merged = { ...(base || { types: [] }), id: p.id, name: p.name, region: p.region, location: p.location };
    if (p.obtain === '进化') merged.obtain = '进化';
    map.set(p.id, merged);
  });
  return [...map.values()];
}

// 根据全国图鉴编号加载图片。
function imageUrl(pokemon) {
  const id = String(pokemon.id || '').replace(/^0+/, '');
  return id && Number(id) > 0 && Number(id) <= 1025 ? `images/${Number(id).toString().padStart(3, '0')}.png` : '';
}

// 本地图片不存在时的网络备用地址；图片下载完成后通常不会使用这个地址。
function remoteImageUrl(pokemon) {
  const id = String(pokemon.id || '').replace(/^0+/, '');
  return id && Number(id) > 0 && Number(id) <= 1025
    ? `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${Number(id)}.png`
    : '';
}

// 在完整全图鉴（含管理新增/修改同步）数据中查找编号对应的精灵。
function byId(id) {
  const key = String(id).replace(/^0+/, '');
  return resolveAllPokedex().find((pokemon) => String(pokemon.id).replace(/^0+/, '') === key);
}

// 统一精灵编号格式为三位补零字符串（如 "084"），保证与 caught 列表、数据文件中的 id 一致。
function normId(id) {
  return String(id).replace(/^0+/, '').padStart(3, '0');
}

// 赤红内「初始宝可梦」列表：基础生效清单（原清单 + 管理新增/修改）+ 捕获状态 / 搜索过滤，保持地区 / 道路排序。
function filteredMainList() {
  const caught = getCaught();
  return list.filter((pokemon) => {
    const matchesFilter = activeFilter === 'all' || (activeFilter === 'caught' ? caught.has(pokemon.id) : !caught.has(pokemon.id));
    const text = `${pokemon.id} ${pokemon.name} ${pokemon.region || ''} ${pokemon.location || ''}`;
    return matchesFilter && (!query || text.includes(query));
  });
}

// 类型中文名转 CSS 类名（用于配色）。
function typeClass(name) {
  const map = { '一般': 'normal', '火': 'fire', '水': 'water', '电': 'electric', '草': 'grass', '冰': 'ice', '格斗': 'fighting', '毒': 'poison', '地面': 'ground', '飞行': 'flying', '超能': 'psychic', '虫': 'bug', '岩石': 'rock', '幽灵': 'ghost', '龙': 'dragon', '恶': 'dark', '钢': 'steel', '妖精': 'fairy' };
  return map[name] || 'normal';
}

// 统一生成精灵卡片（赤红图鉴列表用）。
// mode：main/starter 列表 = 显示勾选标记；obtained（全图鉴）= 仅展示，点击查看知识库资料。
function cardHtml(pokemon, caught, mode = 'main') {
  const image = imageUrl(pokemon);
  const isCaught = caught.has(pokemon.id);
  const reveal = mode !== 'obtained';
  const checkHtml = reveal ? `<span class="check" data-toggle="${pokemon.id}" title="点击标记已确认">${isCaught ? '✓' : '·'}</span>` : '';
  const cardCls = mode === 'obtained' ? 'card' : (isCaught ? 'card caught' : 'card uncaught');
  return `<article class="${cardCls}" data-id="${pokemon.id}">
    <div class="card-top"><span class="number">#${pokemon.id}</span>${checkHtml}</div>
    <div class="poke-icon">${image ? `<img src="${image}" data-remote="${remoteImageUrl(pokemon)}" alt="${pokemon.name || '宝可梦'}" loading="lazy" onerror="if(this.dataset.remote && this.src.indexOf(this.dataset.remote) < 0){this.src=this.dataset.remote}else{this.parentElement.classList.add('image-failed');this.remove()}">` : '<span>?</span>'}</div>
    <h4>${pokemon.name || '未命名宝可梦'}</h4>
    <div class="types">${(pokemon.types || []).map((t) => `<span class="type type-${typeClass(t)}">${t}</span>`).join('')}</div>
    <div class="meta">${pokemon.obtain === '进化' ? '进化' : (pokemon.region || '地区未知')} · ${pokemon.location || '地点未知'}</div>
  </article>`;
}

function render() {
  const caught = getCaught();
  const list = filteredMainList();
  $('#dexGrid').innerHTML = list.map((pokemon) => cardHtml(pokemon, caught)).join('');
  $('#emptyState').classList.toggle('hidden', list.length > 0);
  $('#resultCount').textContent = `显示 ${list.length} 条`;
  document.querySelectorAll('#dexGrid .card').forEach((card) => {
    card.onclick = () => openDetail(card.dataset.id);
    const toggle = card.querySelector('[data-toggle]');
    if (toggle) toggle.onclick = (event) => { event.stopPropagation(); toggleCaught(toggle.dataset.toggle); };
  });
  // 副界面仅在自身操作或捕获状态变化时重绘（见 toggleCaught/resetAll），
  // 避免初始宝可梦面板搜索时每次按键都重建全图鉴近 600 张卡片造成卡顿。
  updateStats();
}

// 填充「全图鉴」子标签的类型 / 地区下拉选项（仅当为空时填充一次，保留用户选择）。
function populateSecondarySelects() {
  const typeSel = $('#secTypeSelect');
  const regionSel = $('#secRegionSelect');
  if (typeSel && typeSel.options.length <= 1) {
    const types = [...new Set(allSeed.flatMap((p) => p.types || []))].sort();
    typeSel.innerHTML = `<option value="">全部类型</option>` + types.map((t) => `<option value="${t}">${t}</option>`).join('');
  }
  if (regionSel && regionSel.options.length <= 1) {
    const regions = [...new Set(allSeed.map((p) => p.region).filter(Boolean))].sort();
    regionSel.innerHTML = `<option value="">全部地区</option>` + regions.map((r) => `<option value="${r}">${r}</option>`).join('');
  }
}

// 赤红内「全图鉴」子标签：数据源为同步合并的全图鉴（含管理新增/修改/删除）。
// 纯展示：无捕获 / 确认逻辑，支持类型 / 地区筛选 + 搜索；点击卡片打开知识库资料。
function renderSecondary() {
  const all = resolveAllPokedex();
  populateSecondarySelects();

  let list = all;

  // 按类型 / 地区进一步过滤。
  if (secTypeFilter || secRegionFilter) {
    list = list.filter((pokemon) => {
      const types = pokemon.types || [];
      return (!secTypeFilter || types.includes(secTypeFilter)) && (!secRegionFilter || (pokemon.region || '') === secRegionFilter);
    });
  }

  // 按名称 / 编号搜索。
  if (secQuery) {
    list = list.filter((pokemon) => {
      const text = `${pokemon.id} ${pokemon.name} ${pokemon.region || ''} ${pokemon.location || ''}`;
      return text.includes(secQuery);
    });
  }

  const grid = $('#secondaryCaughtGrid');
  $('#secondaryCaughtEmpty').classList.toggle('hidden', list.length > 0);
  $('#secondaryResultCount').textContent = `显示 ${list.length} 条`;

  // 全图鉴统一按图鉴编号从小到大排列。
  list = [...list].sort((a, b) => a.id.localeCompare(b.id));
  grid.innerHTML = list.map((pokemon) => cardHtml(pokemon, new Set(), 'obtained')).join('');

  // 点击卡片 → 弹窗内展示知识库资料（无捕获标记）。
  document.querySelectorAll('#secondaryCaughtGrid .card').forEach((card) => {
    card.onclick = () => openDetail(card.dataset.id, { kb: true, noCaught: true });
  });
}

// 全局重置：清空全部捕获记录，恢复初始状态（未确认 = 全部宝可梦）。
function resetAll() {
  if (!window.confirm('确定要全局重置吗？将清空全部捕获记录和未确认列表，此操作无法撤销。')) return;
  state = { caught: [] };
  activeFilter = 'uncaught';
  query = '';
  secTypeFilter = '';
  secRegionFilter = '';
  secQuery = '';
  $('#searchInput').value = '';
  $('#secSearchInput').value = '';
  $('#secTypeSelect').value = '';
  $('#secRegionSelect').value = '';
  document.querySelectorAll('#startersPanel .filter').forEach((button) => button.classList.toggle('active', button.dataset.filter === activeFilter));
  // 清理旧版本遗留的存储键。
  localStorage.removeItem('pokemon-caught');
  localStorage.removeItem('pokemon-evolution-chains');
  saveState();
  render();
  if (secondaryViewRendered) renderSecondary();
}

function toggleCaught(id) {
  const caught = getCaught();
  caught.has(id) ? caught.delete(id) : caught.add(id);
  state.caught = [...caught];
  saveState();
  render();
  if (secondaryViewRendered) renderSecondary();
}

// 打开详情弹窗：展示精灵信息与进化链。
// opts.kb = 在全图鉴中点击 → 追加「知识库资料」区块；opts.noCaught = 全图鉴不显示捕获标记按钮。
// lastDetailOpts 记住本次打开方式，进化链内点击其他精灵时沿用同一上下文（全图鉴→仍走全图鉴样式）。
let lastDetailOpts = {};
function openDetail(id, opts) {
  opts = opts || {};
  lastDetailOpts = opts;
  const withKb = !!opts.kb;
  const showCaughtToggle = !opts.noCaught;
  const pokemon = byId(id) || list.find((p) => p.id === id);
  if (!pokemon) return;
  const caught = getCaught();
  const isCaught = caught.has(pokemon.id);
  const image = imageUrl(pokemon);
  const regionText = pokemon.obtain === '进化' ? '进化' : (pokemon.region || '地区未知');
  const imgTag = image ? `<img src="${image}" data-remote="${remoteImageUrl(pokemon)}" alt="${pokemon.name || '宝可梦'}" onerror="if(this.dataset.remote && this.src.indexOf(this.dataset.remote) < 0){this.src=this.dataset.remote}else{this.parentElement.classList.add('image-failed');this.remove()}">` : '<span>?</span>';

  const toggleBtn = showCaughtToggle ? `<div class="modal-action"><button class="modal-btn primary" id="modalToggleCaught">${isCaught ? '取消已确认' : '标记已确认'}</button></div>` : '';
  const kbBlock = withKb ? '<div class="modal-kb"><h3>知识库资料</h3><div id="modalKbInfo" class="kb-loading"><span></span> 正在从本地知识库检索资料…</div></div>' : '';

  $('#modalBody').innerHTML = `
    <div class="modal-icon">${imgTag}</div>
    <div class="modal-number">#${pokemon.id}</div>
    <h2 id="detailName">${pokemon.name || '未命名宝可梦'}</h2>
    <div class="modal-meta">${(pokemon.types || []).map((t) => `<span class="modal-tag type type-${typeClass(t)}">${t}</span>`).join('')}<span class="modal-tag">${regionText}</span><span class="modal-tag">${pokemon.location || '地点未知'}</span></div>
    <div class="modal-evo"><h3>进化链</h3><div class="evo-row" id="modalEvoRow"><span class="modal-hint">加载中…</span></div></div>
    ${toggleBtn}${kbBlock}
  `;

  openModal();
  if (showCaughtToggle) $('#modalToggleCaught').onclick = () => { toggleCaught(pokemon.id); closeModal(); };
  renderEvolutionChain(pokemon);
  if (withKb) {
    if (window.kbAPI) loadKbInfo(pokemon.name, $('#modalKbInfo'));
    else { $('#modalKbInfo').className = 'modal-nokb'; $('#modalKbInfo').innerHTML = '<div class="kb-error">知识库为桌面版离线功能，浏览器版无本地索引</div>'; }
  }
}

// 知识库「按名称检索第一个匹配文档」→ 交给 loadKbByUid 渲染到指定容器。
async function loadKbInfo(name, boxEl) {
  if (!window.kbAPI) { boxEl.className = 'modal-nokb'; boxEl.innerHTML = '<div class="kb-error">知识库为桌面版离线功能，浏览器版无本地索引</div>'; return; }
  try {
    const hits = await window.kbAPI.search(String(name || '').trim(), 8);
    if (!hits || !hits.length) { boxEl.className = 'modal-nokb'; boxEl.innerHTML = '<div class="kb-error">本地知识库中未找到「' + esc(name) + '」的资料</div>'; return; }
    const core = (t) => (t || '').split(/[（(]/)[0];
    const hit = hits.find((h) => core(h.title) === core(name)) || hits.find((h) => h.title.includes(core(name)) || core(name).includes(core(h.title))) || hits[0];
    loadKbByUid(hit.doc, boxEl);
  } catch (err) {
    boxEl.className = 'modal-nokb';
    boxEl.innerHTML = '<div class="kb-error">知识库资料加载失败：' + esc((err && err.message) || err) + '</div>';
  }
}

// 渲染单篇知识库文档到弹窗区块；文档内 doc?uid= 链接在弹窗内继续跳转（不切走当前视图）。
async function loadKbByUid(uid, boxEl) {
  boxEl.className = 'kb-loading';
  boxEl.innerHTML = '<span></span> 正在加载文档…';
  let d;
  try { d = await window.kbAPI.doc(String(uid || '')); } catch (err) { d = null; }
  if (!d) { boxEl.className = 'modal-nokb'; boxEl.innerHTML = '<div class="kb-error">未找到该文档：' + esc(uid) + '</div>'; return; }
  boxEl.className = 'kb-doc';
  let html = '<div class="kb-doc-head"><span class="kb-doc-cat">' + esc(d.catCn || '') + '</span><h2>' + esc(d.title) + '</h2>' + (d.tags && d.tags.length ? '<div class="kb-doc-tags">' + d.tags.map((t) => '<span>' + esc(t) + '</span>').join('') + '</div>' : '') + '</div>';
  html += kbFixImg(d.imgHtml || '');
  html += d.statHtml || '';
  html += '<div class="kb-doc-body">' + (d.bodyHtml || '<p>（无正文）</p>') + '</div>';
  if (d.url) html += '<p class="kb-doc-src">原文：' + esc(d.url) + '</p>';
  boxEl.innerHTML = html;
  boxEl.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href') || '';
    a.onclick = (e) => {
      e.preventDefault();
      if (/^doc\?uid=/.test(href)) {
        let u = href.split('uid=')[1] || '';
        try { u = decodeURIComponent(u); } catch (err) { /* keep */ }
        loadKbByUid(u, boxEl);
      } else if (/^https?:/.test(href)) {
        if (window.kbAPI && window.kbAPI.openExternal) window.kbAPI.openExternal(href);
        else window.open(href);
      }
    };
  });
}

function openModal() {
  $('#detailModal').classList.remove('hidden');
}

function closeModal() {
  $('#detailModal').classList.add('hidden');
}

// 在弹窗中渲染当前精灵的进化链，直接读取本地数据，完全离线。
function renderEvolutionChain(pokemon) {
  const row = $('#modalEvoRow');
  const baseId = normId(pokemon.id); // 统一为 "084" 形式
  const chainIds = (window.EVOLUTION_CHAINS && window.EVOLUTION_CHAINS[baseId]) || null;

  const renderRow = (ids) => {
    const caught = getCaught();
    const nodes = ids.map((chainId) => {
      const match = byId(chainId);
      const img = match ? imageUrl(match) : '';
      const imgTag = img ? `<img src="${img}" data-remote="${remoteImageUrl(match)}" loading="lazy" onerror="if(this.dataset.remote && this.src.indexOf(this.dataset.remote) < 0){this.src=this.dataset.remote}else{this.remove()}">` : '<span>?</span>';
      return `<div class="evo-node ${chainId === baseId ? 'current' : ''} ${caught.has(chainId) ? 'caught' : ''}" data-evoid="${chainId}" title="${match ? match.name : '#' + chainId}">${imgTag}</div>`;
    });
    row.innerHTML = nodes.join('<span class="evo-arrow">→</span>');
    row.querySelectorAll('.evo-node').forEach((node) => { node.onclick = () => openDetail(node.dataset.evoid, lastDetailOpts); });
  };

  if (chainIds) {
    renderRow(chainIds);
  } else {
    row.innerHTML = '<span class="modal-hint">暂无进化链数据</span>';
  }
}

function updateStats() {
  const caught = getCaught();

  // 初始宝可梦子标签进度：基于生效列表（原清单 + 管理新增/修改）。
  const mainTotal = list.length;
  const listIds = new Set(list.map((pokemon) => pokemon.id));
  const mainCount = [...caught].filter((id) => listIds.has(id)).length;
  const mainPercent = mainTotal ? Math.round((mainCount / mainTotal) * 100) : 0;
  $('#caughtCount').textContent = mainCount;
  $('#totalCount').textContent = mainTotal;
  $('#progressPercent').textContent = `${mainPercent}%`;
  $('#progressBar').style.width = `${mainPercent}%`;

  $('#allCount').textContent = mainTotal;
  $('#caughtFilterCount').textContent = mainCount;
  $('#uncaughtCount').textContent = Math.max(0, mainTotal - mainCount);
  $('#resultTitle').textContent = activeFilter === 'caught' ? '已获得' : activeFilter === 'uncaught' ? '未获得' : '全部宝可梦';
}

// 赤红子标签切换：初始宝可梦（277 清单） / 全图鉴（602 全图鉴）。
function switchDexTab(tab) {
  document.querySelectorAll('#mainView .dex-tab').forEach((button) => button.classList.toggle('active', button.dataset.dextab === tab));
  document.querySelectorAll('#redSubmenu .side-sub').forEach((button) => button.classList.toggle('active', button.dataset.dextab === tab));
  $('#startersPanel').classList.toggle('hidden', tab !== 'starters');
  $('#fullPanel').classList.toggle('hidden', tab !== 'full');
  if (tab === 'full' && !secondaryViewRendered) {
    secondaryViewRendered = true;
    renderSecondary();
  }
}

// 赤红子菜单展开/收起（并同步左侧箭头状态）：与「工具」交互一致。
function redSubOpen() {
  const sub = $('#redSubmenu');
  if (sub) sub.classList.remove('hidden');
  const el = document.querySelector('.side-link[data-view="main"]');
  if (el) el.classList.add('open');
}
function redSubClose() {
  const sub = $('#redSubmenu');
  if (sub) sub.classList.add('hidden');
  const el = document.querySelector('.side-link[data-view="main"]');
  if (el) el.classList.remove('open');
}

// 「工具」子菜单展开/收起（并同步左侧箭头状态）
function toolsSubOpen() {
  const sub = $('#toolsSubmenu');
  if (sub) sub.classList.remove('hidden');
  const tl = document.querySelector('.side-link[data-view="tools"]');
  if (tl) tl.classList.add('open');
}
function toolsSubClose() {
  const sub = $('#toolsSubmenu');
  if (sub) sub.classList.add('hidden');
  const tl = document.querySelector('.side-link[data-view="tools"]');
  if (tl) tl.classList.remove('open');
}

// 「五地区攻略」子菜单展开/收起（仅折叠展开，不切换主视图）
function guidesSubOpen() {
  const sub = $('#guidesSubmenu');
  if (sub) sub.classList.remove('hidden');
  const gl = document.querySelector('.side-link[data-view="guides"]');
  if (gl) gl.classList.add('open');
}
function guidesSubClose() {
  const sub = $('#guidesSubmenu');
  if (sub) sub.classList.add('hidden');
  const gl = document.querySelector('.side-link[data-view="guides"]');
  if (gl) gl.classList.remove('open');
}

// 「文档」子菜单展开/收起（并同步左侧箭头状态），与「工具」交互一致。
function docsSubOpen() {
  const sub = $('#docsSubmenu');
  if (sub) sub.classList.remove('hidden');
  const dl = document.querySelector('.side-link[data-view="docs"]');
  if (dl) dl.classList.add('open');
}
function docsSubClose() {
  const sub = $('#docsSubmenu');
  if (sub) sub.classList.add('hidden');
  const dl = document.querySelector('.side-link[data-view="docs"]');
  if (dl) dl.classList.remove('open');
}

function switchView(view) {
  document.querySelectorAll('.side-link').forEach((link) => link.classList.toggle('active', link.dataset.view === view));
  $('#mainView').classList.toggle('hidden', view !== 'main');
  $('#kingView').classList.toggle('hidden', view !== 'king');
  $('#kbView').classList.toggle('hidden', view !== 'kb');
  $('#docsView').classList.toggle('hidden', view !== 'docs');
  $('#toolsView').classList.toggle('hidden', view !== 'tools');
  $('#guidesView').classList.toggle('hidden', view !== 'guides');
  // 「工具」下方子选项列表：进入工具时展开，切到其它视图时收起
  if (view === 'tools') toolsSubOpen(); else toolsSubClose();
  // 「文档」与「工具」一致
  if (view === 'docs') docsSubOpen(); else docsSubClose();
  // 「赤红」与工具一致：进入主视图展开子选项，切走收起
  if (view === 'main') redSubOpen(); else redSubClose();
  // 「五地区攻略」与工具一致：进入展开子选项，切走收起
  if (view === 'guides') guidesSubOpen(); else guidesSubClose();
  if (view === 'king' && !kingRendered) {
    kingRendered = true;
    renderKing();
  }
  if (view === 'kb' && !kbRendered) {
    kbRendered = true;
    initKb();
  }
  if (view === 'docs' && !docsRendered) {
    docsRendered = true;
    renderDocs();
  }
  if (view === 'tools' && !toolsRendered) {
    toolsRendered = true;
    renderTools();
  }
  if (view === 'guides' && !guidesRendered) {
    initGuides();
  }
}

// ---- 管理模式：新增 / 修改主界面数据（密码校验，非管理员不可进入） ----
function openAdminModal() {
  $('#adminModal').classList.remove('hidden');
  if (adminUnlocked) {
    $('#adminLock').classList.add('hidden');
    $('#adminPanel').classList.remove('hidden');
    renderAdminList('');
  } else {
    $('#adminLock').classList.remove('hidden');
    $('#adminPanel').classList.add('hidden');
    $('#adminPassword').value = '';
    $('#adminError').classList.add('hidden');
    $('#adminPassword').focus();
  }
}

function closeAdminModal() {
  $('#adminModal').classList.add('hidden');
}

function tryAdminUnlock() {
  if ($('#adminPassword').value === ADMIN_PASSWORD) {
    adminUnlocked = true;
    sessionStorage.setItem('pokemon-admin', '1');
    $('#adminLock').classList.add('hidden');
    $('#adminPanel').classList.remove('hidden');
    renderAdminList('');
  } else {
    $('#adminError').classList.remove('hidden');
  }
}

// 渲染可编辑条目列表（按当前生效排序；支持关键字过滤）。
function renderAdminList(keyword) {
  const kw = String(keyword || '').trim();
  const items = list.filter((p) => !kw || `${p.id} ${p.name} ${p.region || ''} ${p.location || ''}`.includes(kw));
  $('#adminList').innerHTML = items.length
    ? items.map((p) => `<button class="admin-item" data-aid="${p.id}"><span>#${p.id}</span>${p.name}<em>${p.region || ''} · ${p.location || ''}</em></button>`).join('')
    : '<div class="admin-empty">暂无匹配条目</div>';
  $('#adminList').querySelectorAll('.admin-item').forEach((btn) => {
    btn.onclick = () => fillAdminForm(btn.dataset.aid);
  });
}

// 将选中条目填入表单（修改模式：编号可改，改动编号视为“原编号移除 + 新编号新增”）。
function fillAdminForm(id) {
  const item = list.find((p) => p.id === id);
  if (!item) return;
  $('#adminFormTitle').textContent = `修改 #${item.id} ${item.name}`;
  $('#adminPrevId').value = item.id;
  $('#adminNewId').value = item.id;
  $('#adminNewId').disabled = false;
  $('#adminName').value = item.name || '';
  $('#adminRegion').value = item.region || '';
  $('#adminLocation').value = item.location || '';
  $('#adminObtain').value = item.obtain || '';
}

// 清空表单，切换为新增模式。
function resetAdminForm() {
  $('#adminFormTitle').textContent = '新增条目';
  $('#adminPrevId').value = '';
  $('#adminNewId').value = '';
  $('#adminNewId').disabled = false;
  $('#adminName').value = '';
  $('#adminRegion').value = '';
  $('#adminLocation').value = '';
  $('#adminObtain').value = '';
  $('#adminNewId').focus();
}

function saveAdminEntry() {
  const prevId = $('#adminPrevId').value.trim();
  const id = normId($('#adminNewId').value.trim());
  const name = $('#adminName').value.trim();
  if (!id || !name) { alert('请填写编号和名称'); return; }
  applyOverride({ id, name, region: $('#adminRegion').value, location: $('#adminLocation').value, obtain: $('#adminObtain').value }, prevId);
  render();
  renderAdminList($('#adminListSearch').value);
  resetAdminForm();
  // 修改后的信息永久保留到数据源文件。
  persistToFile();
}

// 立即把当前生效数据写入数据源文件（与保存等价，供单独导出用）。
function exportDataFile() {
  persistToFile();
}

$('#adminBtn').onclick = openAdminModal;
$('#adminClose').onclick = closeAdminModal;
$('#adminBackdrop').onclick = closeAdminModal;
$('#adminUnlockBtn').onclick = tryAdminUnlock;
$('#adminPassword').addEventListener('keydown', (event) => { if (event.key === 'Enter') tryAdminUnlock(); });
// 输入搜索防抖：按键间隔内不重建，避免全量渲染卡顿。
function debounceInput(fn, ms = 160) {
  let timer = null;
  return (event) => {
    const value = event.target.value.trim();
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; fn(value); }, ms);
  };
}
$('#adminListSearch').oninput = debounceInput((value) => renderAdminList(value), 120);
$('#adminNewBtn').onclick = resetAdminForm;
$('#adminSaveBtn').onclick = saveAdminEntry;
$('#adminExportBtn').onclick = exportDataFile;
$('#adminCancelBtn').onclick = closeAdminModal;

$('#modalClose').onclick = closeModal;
$('#modalBackdrop').onclick = closeModal;
$('#resetBtn').onclick = resetAll;
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') { closeModal(); closeAdminModal(); } });

document.querySelectorAll('.side-link').forEach((link) => {
  link.onclick = () => {
    const view = link.dataset.view;
    if (view === 'guides') {
      // 已在当前视图再点一次 → 收起子选项；否则进入该视图并展开（与「工具」一致）
      const alreadyOpen = !$('#guidesSubmenu').classList.contains('hidden');
      switchView('guides');
      if (alreadyOpen) guidesSubClose(); else guidesSubOpen();
      return;
    }
    if (view === 'tools' || view === 'main' || view === 'docs') {
      // 已在当前视图再点一次 → 收起子选项；否则进入该视图并展开（「赤红」「文档」「工具」一致）
      const subId = view === 'tools' ? 'toolsSubmenu' : (view === 'docs' ? 'docsSubmenu' : 'redSubmenu');
      const alreadyOpen = !document.getElementById(subId).classList.contains('hidden');
      switchView(view);
      if (alreadyOpen) {
        if (view === 'tools') toolsSubClose();
        else if (view === 'docs') docsSubClose();
        else redSubClose();
      }
    } else {
      switchView(view);
    }
  };
});
document.querySelectorAll('#guidesSubmenu .side-sub').forEach((button, i) => {
  button.onclick = () => { switchView('guides'); selectGuideTab(i); };
});

// ===================== 五地区攻略：右侧视图（全部爬取 + 标签切换） =====================
// 进入「五地区攻略」视图时并行抓取全部论坛主题，内容缓存在主进程（10 分钟内），切换标签秒开。
const GUIDE_ITEMS = Array.from(document.querySelectorAll('#guidesSubmenu .side-sub')).map((b) => ({
  label: b.textContent.trim(),
  url: b.dataset.guideUrl
}));
let guideDocs = [];        // 每篇状态：{ status: loading|ok|error, html, title, url, cached, msg }
let activeGuideTab = 0;
let guidesRendered = false;

function selectGuideTab(i) {
  if (i < 0 || i >= GUIDE_ITEMS.length) return;
  activeGuideTab = i;
  document.querySelectorAll('#guideTabBar .dex-tab').forEach((b, idx) => b.classList.toggle('active', idx === i));
  renderGuideContent(i);
}

function renderGuideContent(i) {
  const shell = $('#guidesDoc');
  const item = GUIDE_ITEMS[i];
  const d = guideDocs[i];
  if (!d || d.status === 'loading') {
    shell.innerHTML = '<div class="guide-state"><div class="guide-spinner"></div><span>正在抓取《' + esc(item.label) + '》…</span></div>';
    $('#guidesSource').textContent = '';
    return;
  }
  if (d.status === 'error') {
    const openBtn = window.kbAPI && window.kbAPI.openExternal
      ? '<button class="admin-btn ghost" onclick="window.kbAPI.openExternal(\'' + String(item.url).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + '\')">在浏览器打开</button>'
      : '';
    shell.innerHTML = '<div class="guide-state guide-error"><span>《' + esc(item.label) + '》抓取失败：' + esc(d.msg || '未知错误') + '</span><div class="guide-actions"><button class="admin-btn" onclick="retryGuide(' + i + ')">重试</button>' + openBtn + '</div></div>';
    $('#guidesSource').textContent = '';
    return;
  }
  const posts = d.posts || [];
  let html = '';
  posts.forEach((p, idx) => {
    const num = idx + 1;
    const meta = '第 ' + num + ' 楼' + (p.author ? ' · ' + esc(p.author) : '') + (p.date ? ' · ' + esc(p.date) : '');
    if (idx === 0) {
      // 首帖（楼主完整攻略）默认展开
      html += '<section class="g-post g-post--op"><div class="g-post-meta">' + meta + '</div><div class="g-post-op-body"><div class="guide-doc">' + p.html + '</div></div></section>';
    } else {
      // 评论楼层默认折叠，点击展开（评论区也是攻略正文的延续）
      html += '<section class="g-post g-post--reply"><button type="button" class="g-post-head"><span class="g-post-title">评论补充</span><span class="g-post-sub">' + meta + '</span><i class="g-arr">▸</i></button><div class="g-post-body"><div class="guide-doc">' + p.html + '</div></div></section>';
    }
  });
  shell.innerHTML = html;
  $('#guidesTitle').textContent = d.title || item.label;
  $('#guidesSource').textContent = '共 ' + posts.length + ' 楼 · 来源：' + d.url + (d.cached ? ' · 已缓存' : ' · 实时抓取');
}

async function retryGuide(i) {
  guideDocs[i] = { status: 'loading' };
  renderGuideContent(i);
  await fetchAllGuides([i], false);
  renderGuideContent(i);
  updateGuidesStats();
}

// 并行抓取指定索引（全部抓取时 indexes 为 null），woker 并发限制 2，防止论坛限速。
async function fetchAllGuides(indexes, force) {
  const targets = indexes || GUIDE_ITEMS.map((_, i) => i);
  let cursor = 0;
  const pool = [];
  const worker = async (w) => {
    while (cursor < targets.length) {
      const i = targets[cursor++];
      const item = GUIDE_ITEMS[i];
      guideDocs[i] = { status: 'loading' };
      if (i === activeGuideTab) renderGuideContent(i);
      try {
        const r = await window.kbAPI.fetchGuide(item.url, force);
        if (r && r.ok) guideDocs[i] = { status: 'ok', posts: (r.posts || []).map((p) => ({ author: p.author || '', date: p.date || '', html: p.html || '' })), title: r.title || item.label, url: r.url, cached: !!r.cached };
        else guideDocs[i] = { status: 'error', msg: (r && r.error) || '抓取失败' };
      } catch (err) {
        guideDocs[i] = { status: 'error', msg: String(err && err.message ? err.message : err) };
      }
      if (i === activeGuideTab) { renderGuideContent(i); updateGuidesStats(); }
    }
  };
  const n = Math.min(2, targets.length || 1);
  for (let w = 0; w < n; w++) pool.push(worker(w));
  await Promise.all(pool);
}

async function initGuides() {
  guidesRendered = true;
  const bar = $('#guideTabBar');
  bar.innerHTML = '';
  GUIDE_ITEMS.forEach((g, i) => {
    const b = document.createElement('button');
    b.className = 'dex-tab' + (i === activeGuideTab ? ' active' : '');
    b.dataset.index = String(i);
    b.textContent = g.label;
    b.onclick = () => selectGuideTab(i);
    bar.appendChild(b);
  });
  guideDocs = GUIDE_ITEMS.map(() => ({ status: 'loading' }));
  activeGuideTab = 0;
  renderGuideContent(0);
  updateGuidesStats();
  await fetchAllGuides(null, false);
  updateGuidesStats();
}

function updateGuidesStats() {
  const ok = guideDocs.filter((d) => d && d.status === 'ok').length;
  const err = guideDocs.filter((d) => d && d.status === 'error').length;
  const total = GUIDE_ITEMS.length;
  $('#guidesStats').textContent = (ok + err) >= total
    ? (ok + '/' + total + ' 篇已抓取' + (err ? '（' + err + ' 篇失败）' : ''))
    : '正在抓取 ' + (ok + err) + '/' + total + '…';
}

$('#guidesRefreshBtn').onclick = () => { updateGuidesStats(); fetchAllGuides(null, true); };
// 正文内链接：拦截默认行为，经系统浏览器打开，避免新开空 Electron 窗口
$('#guidesDoc').addEventListener('click', (event) => {
  // 评论楼层折叠/展开
  const head = event.target.closest('.g-post-head');
  if (head) {
    head.parentElement.classList.toggle('g-post--open');
    return;
  }
  // 论坛折叠块（ipsSpoiler 转换的 .g-spoiler）展开/收起
  const sp = event.target.closest('.g-spoiler-btn');
  if (sp) {
    sp.parentElement.classList.toggle('open');
    return;
  }
  const a = event.target.closest('a[href]');
  if (a && window.kbAPI && window.kbAPI.openExternal) {
    event.preventDefault();
    window.kbAPI.openExternal(a.href);
  }
});
document.querySelectorAll('#mainView .dex-tab').forEach((button) => { button.onclick = () => switchDexTab(button.dataset.dextab); });
$('#searchInput').oninput = debounceInput((value) => { query = value; render(); });
$('#secSearchInput').oninput = debounceInput((value) => { secQuery = value; renderSecondary(); });
document.querySelectorAll('#startersPanel .filter').forEach((button) => { button.onclick = () => { document.querySelector('#startersPanel .filter.active').classList.remove('active'); button.classList.add('active'); activeFilter = button.dataset.filter; render(); }; });
$('#secTypeSelect').onchange = (event) => { secTypeFilter = event.target.value; renderSecondary(); };
$('#secRegionSelect').onchange = (event) => { secRegionFilter = event.target.value; renderSecondary(); };

// 启动引导：桌面端（Electron）优先从 userData/pokemon-data.json 恢复进度与管理数据，
// 然后按已恢复的状态构建生效列表并渲染；浏览器/PWA 直接使用 localStorage。
async function bootstrap() {
  if (window.dexAPI) {
    try {
      const fileData = await window.dexAPI.readData();
      if (fileData && typeof fileData === 'object') {
        if (Array.isArray(fileData.caught)) state.caught = fileData.caught.slice();
        if (fileData.overrides && typeof fileData.overrides === 'object') {
          localStorage.setItem(OVERRIDE_KEY, JSON.stringify(fileData.overrides));
        }
      }
    } catch (err) { /* 文件读取失败时回退到 localStorage */ }
  }
  list = buildMainList();
  render();
  await initKing();
}
// 注：bootstrap() 的调用置于文件末尾（需在所有顶层 let/const 声明之后执行，避免 TDZ）

// ===================== 天王对策模块 =====================
// 结构：首页（地区标志）→ 地区页（天王标志）→ 详情页（精灵图片条 + 底部队伍策略树）
const KING_AREA_FIX = { '成都': '城都', '丰源': '丰缘' };
const KING_REGION_ORDER = { '关都': 0, '城都': 1, '丰缘': 2, '神奥': 3, '合众': 4 };
const KING_INVITE_KEY = 'king-invite';
let kingDataSource = Array.isArray(window.KING_DATA) ? window.KING_DATA : []; // 实际生效数据（内置或在线缓存）
let kingRegions = [];      // [{ id, name, img }]
let kingSourceMeta = null; // { source, invite, updated }
let kingRegion = '';       // 当前选中地区（'' = 首页）
let activeKing = null;     // 当前展开的天王对象（null = 未进入详情）
let activeMonster = null;  // 当前选中精灵索引（null = 未选中，互斥单开）
let kingRendered = false;
let kingUpdating = false;

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function normalizeKings(list) {
  return (list || [])
    .map((k) => ({ ...k, areaName: KING_AREA_FIX[k.areaName] || k.areaName || '' }))
    .sort((a, b) => (KING_REGION_ORDER[a.areaName] ?? 99) - (KING_REGION_ORDER[b.areaName] ?? 99) || a.id - b.id);
}

function kingMonsters(k) {
  return k.monsters || [];
}

function kingImg(m, cls) {
  if (!m || !m.img) return `<span class="k-img k-noimg ${cls || ''}">${m && m.label ? esc(m.label[0]) : '?'}</span>`;
  return `<span class="k-img ${cls || ''}"><img src="${m.img}" alt="${esc(m.label || '')}" loading="lazy" onerror="if(!this.dataset.f){this.dataset.f=1;this.parentElement.classList.add('image-failed');this.remove()}" /></span>`;
}

// 由当前生效数据构建地区列表（对象数组：{ id, name, img }，图从内置数据兜底）
function buildKingRegions() {
  const builtin = Array.isArray(window.KING_REGIONS) ? window.KING_REGIONS : [];
  const imgOf = {};
  builtin.forEach((r) => { imgOf[r.name] = r.img || ''; });
  const names = [...new Set(kingDataSource.map((k) => k.areaName))]
    .filter(Boolean)
    .sort((a, b) => (KING_REGION_ORDER[a] ?? 99) - (KING_REGION_ORDER[b] ?? 99));
  return names.map((name) => ({ id: name, name, img: imgOf[name] || '' }));
}

// 递进式策略树（参考 pokeking 项目 build_site.py：根卡即显，分支节点点击展开子层）
function kingRootHtml(s) {
  if (!s) return '';
  let h = '<div class="k-root"><span class="k-root-label">⭐ ' + esc(s.label || '总策略') + '</span>';
  if (s.operate) h += '<span class="k-root-badge">总策略</span>';
  if (s.operate) h += '<div class="k-root-text">' + esc(s.operate) + '</div>';
  if (s.attention) h += '<div class="k-att">🔔 注意：' + esc(s.attention) + '</div>';
  if (s.remark) h += '<div class="k-att remark">💬 ' + esc(s.remark) + '</div>';
  return h + '</div>';
}

function kingNodeHtml(n) {
  if (!n) return '';
  const kids = n.children || [];
  const hasKids = kids.length > 0;
  const att = n.attention ? `<span class="k-tatt">⚠ ${esc(n.attention)}</span>` : '';
  const rem = n.remark ? `<span class="k-tremc">💬 ${esc(n.remark)}</span>` : '';
  const icon = hasKids ? '<span class="k-ticon">▸</span>' : '<span class="k-ticon leaf">•</span>';
  return `<div class="k-tnode">
    <div class="k-trow${hasKids ? '' : ' leaf'}"${hasKids ? ' onclick="kingTgl(this)"' : ''}>
      ${icon}
      ${n.label ? `<span class="k-tlab">${esc(n.label)}</span>` : ''}
      ${n.operate ? `<span class="k-tarr">→</span><span class="k-top">${esc(n.operate)}</span>` : ''}
      ${att}${rem}
    </div>
    ${hasKids ? `<div class="k-tkids">${kids.map((c) => kingNodeHtml(c)).join('')}</div>` : ''}
  </div>`;
}

function kingTgl(el) { el.classList.toggle('open'); }

function kingStrategyTreeHtml(s) {
  if (!s) return '';
  let h = kingRootHtml(s);
  const kids = s.children || [];
  if (kids.length) h += `<div class="k-tlist">${kids.map((c) => kingNodeHtml(c)).join('')}</div>`;
  return h;
}

// 地区页天王卡片：以天王招牌精灵图作为标志
function kingCardHtml(k) {
  const ms = kingMonsters(k);
  const withStrategy = ms.filter((m) => m.strategy && (m.strategy.operate || m.strategy.attention || (m.strategy.children || []).length)).length;
  return `<button class="k-king-card" data-kid="${k.id}">
    <span class="k-king-img">${k.img
      ? `<img src="${k.img}" alt="${esc(k.name)}" loading="lazy" onerror="if(!this.dataset.f){this.dataset.f=1;this.parentElement.classList.add('image-failed')}" />`
      : `<span class="k-area-fallback">${esc(k.name[0])}</span>`}</span>
    <span class="k-king-meta"><b>${esc(k.name)}</b><small>${ms.length} 只精灵 · 有策略 ${withStrategy} 只</small></span>
    <span class="k-king-arrow">›</span>
  </button>`;
}

function refreshKingStatus() {
  const el = $('#kingInviteStatus');
  if (kingSourceMeta) {
    el.textContent = `${kingSourceMeta.source}（${kingSourceMeta.invite}${kingSourceMeta.updated ? ' · ' + kingSourceMeta.updated : ''} 更新）`;
  } else {
    el.textContent = `内置数据（${kingDataSource.length} 位天王）`;
  }
  return el;
}

function setKingStatus(text) {
  const el = refreshKingStatus();
  el.textContent = text;
  return el;
}

function updateKingResultCount() {
  const countEl = $('#kingResultCount');
  if (activeKing) countEl.textContent = `${kingMonsters(activeKing).length} 只精灵`;
  else if (kingRegion) countEl.textContent = `${kingDataSource.filter((k) => k.areaName === kingRegion).length} 位天王`;
  else countEl.textContent = `共 ${kingDataSource.length} 位天王`;
}

// 总调度：首页（地区）→ 地区页（天王）→ 详情页（精灵+队伍策略）
function renderKing() {
  if (!kingRendered) return;
  refreshKingStatus();
  updateKingResultCount();
  const inSub = !!kingRegion || !!activeKing;
  $('#kingHomePage').classList.toggle('hidden', inSub);
  $('#kingSubPage').classList.toggle('hidden', !inSub);
  // 「下一个天王」右上角按钮仅地区页展示；详情页内嵌到「队伍配置与应对策略」标题旁
  $('#kingNextBtn').classList.toggle('hidden', !(kingRegion && !activeKing));
  $('#kingEmpty').classList.add('hidden');
  updateKingNextBtn();
  if (activeKing) { renderKingDetail(); return; }
  if (activeMonster != null) activeMonster = null;
  if (kingRegion) { renderKingGrid(); return; }
  renderKingHome();
}

// 首页：仅显示地区（带代表性标志图）
function renderKingHome() {
  $('#kingViewTitle').textContent = '天王应对策略';
  $('#kingViewTip').textContent = `共 ${kingDataSource.length} 位天王 · ${kingDataSource.reduce((n, k) => n + kingMonsters(k).length, 0)} 条精灵策略。选择地区查看对应的天王与应对策略。`;
  const counts = {};
  kingDataSource.forEach((k) => { counts[k.areaName] = (counts[k.areaName] || 0) + 1; });
  const grid = $('#kingAreaGrid');
  grid.innerHTML = kingRegions.map((r) => `
    <button class="k-area-card" data-area="${esc(r.name)}">
      <span class="k-area-img">${r.img
        ? `<img src="${r.img}" alt="${esc(r.name)}" loading="lazy" onerror="if(!this.dataset.f){this.dataset.f=1;this.parentElement.classList.add('image-failed')}" />`
        : `<span class="k-area-fallback">${esc(r.name[0])}</span>`}</span>
      <span class="k-area-name">${esc(r.name)}</span>
      <span class="k-area-count">${counts[r.name] || 0} 位天王</span>
    </button>`).join('');
  grid.querySelectorAll('.k-area-card').forEach((card) => {
    card.onclick = () => { kingRegion = card.dataset.area; activeKing = null; renderKing(); };
  });
}

// 地区页：该地区天王网格（天王图标志）
function renderKingGrid() {
  $('#kingViewTitle').textContent = `${kingRegion} · 天王列表`;
  $('#kingViewTip').textContent = `${kingRegion} 共 ${kingDataSource.filter((k) => k.areaName === kingRegion).length} 位天王，点击查看应对策略。`;
  const list = kingDataSource.filter((k) => k.areaName === kingRegion);
  const body = $('#kingBody');
  $('#kingEmpty').classList.toggle('hidden', list.length > 0);
  body.innerHTML = `<div class="k-crumbs"><button class="k-back">← 地区首页</button><b>${esc(kingRegion)}</b></div>
    <div class="k-king-grid">${list.map(kingCardHtml).join('')}</div>`;
  body.querySelector('.k-back').onclick = () => { kingRegion = ''; activeKing = null; renderKing(); };
  body.querySelectorAll('.k-king-card').forEach((card) => {
    card.onclick = () => {
      activeKing = kingDataSource.find((k) => String(k.id) === card.dataset.kid) || null;
      renderKing();
    };
  });
}

// 右上角「下一个天王」：按全局顺序跳到下一位；地区页从该地区第一位开始；末尾回到第一位
function kingNext() {
  if (!kingDataSource.length) return;
  const ordered = kingDataSource;
  let idx = activeKing ? ordered.findIndex((k) => String(k.id) === String(activeKing.id)) : -1;
  if (idx < 0 && kingRegion) idx = ordered.findIndex((k) => k.areaName === kingRegion) - 1;
  const next = ordered[(idx + 1) % ordered.length];
  activeKing = next;
  kingRegion = next.areaName;
  activeMonster = null;
  renderKing();
  window.scrollTo({ top: 0 });
}

function updateKingNextBtn() {
  const btn = $('#kingNextBtn');
  if (!btn) return;
  btn.textContent = '下一个天王 ›';
  btn.disabled = !kingDataSource.length;
}

function teamPlayersOf(t) {
  return ((t && t.players) || []).filter((p) => p && typeof p === 'object');
}

// 单只精灵的明细行（队伍配置中仅显示名称与特性/道具/技能，策略在精灵详情区展示）
function monsterInfoRow(m, pname) {
  const info = m ? (m.info || {}) : {};
  const tags = [
    (info.characteristicSet || []).length ? `特性：${esc((info.characteristicSet || []).join('、'))}` : '',
    (info.propSet || []).length ? `道具：${esc((info.propSet || []).join('、'))}` : '',
    (info.skillSet || []).length ? `技能：${esc((info.skillSet || []).join('、'))}` : ''
  ].filter(Boolean).join('');
  return `<div class="k-team-p">
    <div class="k-team-phead"><b>${esc((m && m.label) || pname || '未知精灵')}</b></div>
    ${tags ? `<div class="k-team-pinfo">${tags}</div>` : ''}
  </div>`;
}

// 队伍卡片：队名 + 精灵明细（文字，无图标）+ 每只精灵的应对策略树
function teamCardHtml(k, t, ti) {
  const teamIdx = ti + 1;
  const players = teamPlayersOf(t);
  const rows = players.length
    ? players.map((p) => {
        const m = kingMonsters(k).find((mm) => mm.label === p.name) || null;
        return monsterInfoRow(m, p.name);
      }).join('')
    : '<p class="k-none">暂无阵容数据</p>';
  return `<section class="k-team-card" data-team="${teamIdx}">
    <header class="k-team-head">${esc(t.idx || `${teamIdx} 号队伍`)}</header>
    ${rows}
  </section>`;
}

// 未归属任何队伍的精灵（无 lineupSet 且不在任一队伍阵容中）
function orphanMonsters(k) {
  return kingMonsters(k).filter((m) => {
    if (m.info && Array.isArray(m.info.lineupSet) && m.info.lineupSet.length) return false;
    return !(k.lineups || []).some((t) => teamPlayersOf(t).some((p) => p.name === m.label));
  });
}

function renderKingDetail() {
  const k = activeKing;
  const body = $('#kingBody');
  $('#kingEmpty').classList.add('hidden');
  if (!k) { renderKingGrid(); return; }
  $('#kingViewTitle').textContent = `${k.name} · ${k.areaName}`;
  $('#kingViewTip').textContent = '点击上方精灵图片查看该精灵的应对策略；再点其他精灵可切换，再次点击同一只可收起。';
  const ms = kingMonsters(k);
  if (activeMonster != null && activeMonster >= ms.length) activeMonster = null;
  const stripe = ms.map((m, i) => `<button class="k-mstripe${i === activeMonster ? ' active' : ''}" data-mid="${i}" title="${esc(m.label || '')}">${kingImg(m, 'k-mstripe-img')}</button>`).join('');
  // 队伍配置放到最下面（仅精灵明细，不含策略树）
  const teams = (k.lineups || []).map((t, i) => teamCardHtml(k, t, i)).join('');
  const orphs = orphanMonsters(k);
  const orphanHtml = orphs.length
    ? `<section class="k-team-card" data-team="orphan"><header class="k-team-head">全队通用策略</header>${orphs.map((m) => monsterInfoRow(m, m.label)).join('')}</section>`
    : '';
  body.innerHTML = `
    <div class="k-crumbs"><button class="k-back">← ${esc(k.areaName)} 天王列表</button><b>${esc(k.name)}（${ms.length} 只）</b></div>
    ${ms.length ? `<div class="k-stripe">${stripe}</div>` : ''}
    <div class="k-mpanel" id="kingMonsterPanel">
      <div class="k-panel-empty">点击上方精灵图片，查看该精灵的应对策略</div>
    </div>
    <section class="k-lineups">
      <div class="k-lineups-head"><h4>队伍配置与应对策略</h4><button class="k-next-btn" id="kingDetailNext" title="切换到下一位天王">下一个天王 ›</button></div>
      ${teams}${orphanHtml}
    </section>
  `;
  body.querySelector('.k-back').onclick = () => { activeKing = null; activeMonster = null; renderKing(); };
  body.querySelector('#kingDetailNext').onclick = () => kingNext();
  renderKingMonsterPanel(activeMonster != null ? ms[activeMonster] : null);
  body.querySelectorAll('.k-mstripe').forEach((btn) => {
    btn.onclick = () => setActiveMonster(Number(btn.dataset.mid));
  });
}

// 切换选中精灵（互斥单开：换一只则去掉原来显示新的；同点一只收起）
function setActiveMonster(i) {
  activeMonster = (i === activeMonster) ? null : i;
  document.querySelectorAll('#kingBody .k-mstripe').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.mid) === activeMonster);
  });
  renderKingMonsterPanel(activeMonster != null ? kingMonsters(activeKing)[activeMonster] : null);
}

// 精灵策略详情区：仅渲染选中精灵的递进式应对策略（未选中显示占位）
function renderKingMonsterPanel(m) {
  const panel = $('#kingMonsterPanel');
  if (!panel) return;
  if (!m) {
    panel.innerHTML = '<div class="k-panel-empty">点击上方精灵图片，查看该精灵的应对策略</div>';
    return;
  }
  const info = m.info || {};
  const tags = [
    (info.characteristicSet || []).length ? `特性：${esc((info.characteristicSet || []).join('、'))}` : '',
    (info.propSet || []).length ? `道具：${esc((info.propSet || []).join('、'))}` : '',
    (info.skillSet || []).length ? `技能：${esc((info.skillSet || []).join('、'))}` : ''
  ].filter(Boolean).join('');
  const s = m.strategy || {};
  const hasStrategy = !!(s.operate || s.attention || (s.children || []).length);
  let h = `<div class="k-mpanel-head"><span class="k-mpanel-thumb">${kingImg(m, 'k-mpanel-thumb-img')}</span><div><b>${esc(m.label || '')}</b>${hasStrategy ? '<span class="k-badge">应对策略</span>' : '<span class="k-badge miss">无策略</span>'}</div></div>`;
  if (tags) h += `<div class="k-team-pinfo k-mpanel-info">${tags}</div>`;
  h += hasStrategy
    ? kingStrategyTreeHtml(s)
    : '<p class="k-none">暂无策略数据</p>';
  panel.innerHTML = h;
}

// ---- 邀请码在线更新（仅首页展示；桌面版生效） ----
function setupKingInvite() {
  const input = $('#kingInviteInput');
  const saved = localStorage.getItem(KING_INVITE_KEY);
  if (saved) input.value = saved;

  $('#kingInviteBtn').onclick = bindKingInvite;
  $('#kingRefreshBtn').onclick = refreshKingData;
  $('#kingCancelBtn').onclick = () => { if (window.kingAPI) window.kingAPI.cancel(); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') bindKingInvite(); });

  if (!window.kingAPI) {
    input.disabled = true;
    $('#kingInviteBtn').disabled = true;
    $('#kingRefreshBtn').disabled = true;
    setKingStatus('浏览器版使用内置数据；在线更新仅桌面版可用');
    return;
  }
  window.kingAPI.onProgress((p) => onKingProgress(p));
  window.kingAPI.onDone((p) => onKingDone(p));
}

function onKingProgress(p) {
  if (!p) return;
  if (p.phase === 'king') setKingStatus(`更新中 ${p.index}/${p.total}：${p.text}`);
  else if (p.phase === 'king-error') setKingStatus(p.text);
  else setKingStatus(p.text || '更新中…');
}

async function onKingDone(p) {
  kingUpdating = false;
  $('#kingInviteBtn').disabled = false;
  $('#kingRefreshBtn').disabled = false;
  $('#kingCancelBtn').classList.add('hidden');
  if (p && p.ok) {
    if (p.changed === false) {
      setKingStatus('检查完成，内容与上次一致，无需更新');
      return;
    }
    if (window.kingAPI) {
      try {
        const cached = await window.kingAPI.readCache();
        if (cached && Array.isArray(cached.kings) && cached.kings.length >= 10) {
          kingDataSource = normalizeKings(cached.kings);
          kingRegions = buildKingRegions();
          kingSourceMeta = { source: '在线数据', invite: cached.invite, updated: cached.updated };
          renderKing();
          setKingStatus(`更新成功：${cached.invite}（${cached.updated} 更新）`);
          return;
        }
      } catch (err) { /* ignore */ }
    }
    setKingStatus('更新成功');
  } else {
    setKingStatus('更新失败：' + ((p && p.error) || '未知错误'));
  }
}

// 绑定：校验并保存邀请码后触发更新
function bindKingInvite() {
  const invite = String($('#kingInviteInput').value || '').trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(invite)) { setKingStatus('请输入有效邀请码'); return; }
  localStorage.setItem(KING_INVITE_KEY, invite);
  startKingUpdate(invite);
}

// 更新：使用已保存的邀请码重新抓取
function refreshKingData() {
  const saved = localStorage.getItem(KING_INVITE_KEY);
  if (!saved) { setKingStatus('请先输入邀请码并点击「绑定」'); return; }
  startKingUpdate(saved);
}

async function startKingUpdate(invite) {
  if (kingUpdating) return;
  if (!window.kingAPI) { setKingStatus('在线更新仅桌面版可用'); return; }
  kingUpdating = true;
  $('#kingInviteBtn').disabled = true;
  $('#kingRefreshBtn').disabled = true;
  $('#kingCancelBtn').classList.remove('hidden');
  setKingStatus('正在连接服务器…');
  const res = await window.kingAPI.update(invite);
  if (!res.ok) onKingDone({ ok: false, error: res.error });
}

// 初始化：归一化内置数据 → 桌面端优先加载在线缓存 → 绑定邀请码事件
async function initKing() {
  kingDataSource = normalizeKings(kingDataSource);
  kingRegions = buildKingRegions();
  if (window.kingAPI) {
    try {
      const cached = await window.kingAPI.readCache();
      if (cached && Array.isArray(cached.kings) && cached.kings.length >= 10) {
        kingDataSource = normalizeKings(cached.kings);
        kingRegions = buildKingRegions();
        kingSourceMeta = { source: '在线数据', invite: cached.invite, updated: cached.updated };
      }
    } catch (err) { /* 读缓存失败回退内置数据 */ }
  }
  setupKingInvite();
}

$('#kingNextBtn').onclick = kingNext;

// ===================== 知识库模块（52poke-kb 移植） =====================
let kbRendered = false;
let kbQaBusy = false;
let kbSearchBusy = false;
// ---- 知识图谱 · 原版全量引擎状态 ----
let kbGraphData = null;      // 全量图谱 {nodes, edges, stats}
let kg = null;               // {nodes, edges, adj:[[[v,rel],...]], deg:[]}
let kgPos = [];              // 节点世界坐标 [[x,y],...]
let kgHome = [];             // 分区布局锚点
let kgVis = null;            // 每帧可见节点位图(Int8Array)
let kgCol = null;            // 每帧节点颜色缓存
let kgBgGrad = null, kgBgCW = 0, kgBgCH = 0;   // 背景渐变缓存
let kgView = { x: 0, y: 0, k: 1 };   // 视口(原版: 屏幕=(世界+view)*k + W/2)
let kgPick = -1, kgHover = -1;       // 选中 / 悬停节点
let kgDown = null, kgMoved = 0;      // 拖拽状态
let kgMode = 'part';         // part 全量分区 / sub 聚焦子图 / force 力导 / 3d 球面
let kgSubSet = null, kgSubDepth = 1; // 聚焦子图集合与深度
let kgFilterNode = new Set(), kgFilterRel = new Set();  // 分类/关系过滤
let kgFilterVer = 0;         // 过滤版本(聚合簇缓存失效键)
let kgDegCut = 1;            // 度数裁剪
let kgLofi = false, kgRaf = false, kgLoT = null;        // 低画质 + 重绘节流
let kgFitInit = false;              // 首次进入图谱页时按真实画布重新适配
let kgTouched = false;              // 用户手动拖拽/缩放/定位后不再自动适配
let kgClusters = null, kgClsHover = -1;                 // 低缩放聚合
let kgClustK = 0, kgClustVer = 0;   // 聚合簇缓存键: 缩放 / 过滤版本
let kgRelCount = {}, kgCatCount = {};   // 关系/分类统计(筛选栏+图例)
let kgOrder = null;          // 节点Y序缓存(布局重建后失效, 平移缩放不变)
let kgAnchored = new Set(), kgDragNode = -1;           // 力导: 锚定集合 / 正在拖拽的节点
let kgForceWorker = null, kgForceReq = 0;              // 力导后台 Worker
let kgP3 = [], kgCam = { rx: -0.55, ry: 0.45, dist: 1150 };  // 3D 球面视图
let kgD3Ord = null, kgD3OrdFp = '';                          // 3D 深度排序缓存(相机指纹失效)
let kgImgCache = {};         // 宝可梦头像缓存
let kgImgSpr = {};           // 圆形头像精灵缓存(裁剪一次, 之后纯 drawImage)
// — 渲染优化 (v1.5.7): 布局代数 / 边世界网格 / 离屏静态层 —
let kgLayoutGen = 0;         // 布局代数: 任何位置变更 +1, 网格与静态层据此失效
let kgImgVer = 0;            // 头像加载版本(静态层缓存键: 新头像到齐后重建层)
let kgEdgeGrid = null;       // 边世界坐标网格: {cells:Array<Map<rel,Path2D>>, cols,rows,cell,ox,oy}
let kgEvoEdges = null;       // 进化边索引列表(447条, 渐变/虚线需单独绘制)
let kgGridGen = -1, kgGridVer = -1;   // 网格构建时的布局代数 / 过滤版本
let kgGridTick = null, kgGridPending = false;  // 网格异步预热: 预热期间回退全量批处理
let kgLayerCv = null;        // 离屏静态层(边+节点基座, 视口无变化时直接 blit)
let kgLayerKey = '';         // 静态层缓存键

// markdown 轻渲染（先转义，杜绝注入）
function kbMd(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}
function kbPara(text) {
  const lines = String(text == null ? '' : text).replace(/\r/g, '').split('\n');
  const out = [];
  let inList = false, inCode = false, codeBuf = [];
  for (const ln of lines) {
    const s = ln.trim();
    if (/^```/.test(s)) {
      if (inCode) { out.push('<pre>' + esc(codeBuf.join('\n')) + '</pre>'); codeBuf = []; inCode = false; }
      else inCode = true;
      continue;
    }
    if (inCode) { codeBuf.push(ln); continue; }
    if (!s) { if (inList) { out.push('</ul>'); inList = false; } continue; }
    if (/^###\s+/.test(s)) { if (inList) { out.push('</ul>'); inList = false; } out.push('<h4>' + kbMd(s.replace(/^###\s*/, '')) + '</h4>'); }
    else if (/^##\s+/.test(s)) { if (inList) { out.push('</ul>'); inList = false; } out.push('<h3>' + kbMd(s.replace(/^##\s*/, '')) + '</h3>'); }
    else if (/^#\s+/.test(s)) { if (inList) { out.push('</ul>'); inList = false; } out.push('<h2>' + kbMd(s.replace(/^#\s*/, '')) + '</h2>'); }
    else if (/^[-*•]\s+/.test(s)) { if (!inList) { out.push('<ul>'); inList = true; } out.push('<li>' + kbMd(s.replace(/^[-*•]\s+/, '')) + '</li>'); }
    else if (/^\s*\d+[.、)]\s+/.test(s)) { if (inList) { out.push('</ul>'); inList = false; } out.push('<p class="kb-num">' + kbMd(s) + '</p>'); }
    else { if (inList) { out.push('</ul>'); inList = false; } out.push('<p>' + kbMd(s) + '</p>'); }
  }
  if (inList) out.push('</ul>');
  if (inCode) out.push('<pre>' + esc(codeBuf.join('\n')) + '</pre>');
  return out.join('\n');
}
// 文档图片相对路径 → 知识库目录；并为未标属性的图片补懒加载/异步解码，避免长文档一次性解码全部大图导致滚动卡顿。
function kbFixImg(html) {
  return String(html || '')
    .replace(/src="img\//g, 'src="kb/img/').replace(/src='img\//g, "src='kb/img/")
    .replace(/<img(?![^>]*\bloading=)(?![^>]*\bdecoding=)/g, '<img loading="lazy" decoding="async"');
}

async function initKb() {
  if (!window.kbAPI) {
    $('#kbViewTitle').textContent = '宝可梦知识库（仅桌面版可用）';
    $('#kbStats').textContent = '需在桌面版中使用';
    return;
  }
  try {
    const st = await window.kbAPI.stats();
    if (st && st.ok && st.graph) {
      $('#kbStats').innerHTML = '<b>' + st.docs + '</b> 篇文档 · <b>' + st.chunks + '</b> 个片段 · 图谱 <b>' + st.graph.nodes + '</b> 节点 / <b>' + st.graph.edges + '</b> 边';
    }
    kbGraphData = await window.kbAPI.graph();
  } catch (err) { $('#kbStats').textContent = '知识库加载失败'; }
  if (kbGraphData && kbGraphData.nodes) kgSetup();
  kbWelcome();
}

function switchKbTab(tab) {
  document.querySelectorAll('.kb-tab').forEach((b) => b.classList.toggle('active', b.dataset.kbtab === tab));
  $('#kbQaPanel').classList.toggle('hidden', tab !== 'qa');
  $('#kbSearchPanel').classList.toggle('hidden', tab !== 'search');
  $('#kbGraphPanel').classList.toggle('hidden', tab !== 'graph');
  // 知识图谱 tab：独立全屏页（覆盖整个应用外壳）
  const gp = $('#kbGraphPanel');
  gp.classList.toggle('kb-fullscreen', tab === 'graph');
  document.body.classList.toggle('kb-graph-show', tab === 'graph');
  if (tab === 'graph') requestAnimationFrame(() => { if (!kg) kgSetup(); else { if (!kgTouched) kgFitAll(); kbRedraw(); } });
}

// ---- 攻略工具：TM-技能机 / 重要道具（数据见 tools-data.js，按地区分类、按世代排序）----
let toolsRendered = false;

function switchToolTab(tab) {
  document.querySelectorAll('#toolsSubmenu .side-sub').forEach((b) => b.classList.toggle('active', b.dataset.tooltab === tab));
  document.querySelectorAll('.tool-switch-btn').forEach((b) => b.classList.toggle('active', b.dataset.tooltab === tab));
  $('#toolTmPanel').classList.toggle('hidden', tab !== 'tm');
  $('#toolKeyPanel').classList.toggle('hidden', tab !== 'keyitem');
  // 同步页面标题，点击展示时才更新（两个面板不会同时展示）
  const title = $('#toolsViewTitle');
  if (title) title.textContent = tab === 'keyitem' ? '重要道具收集及使用' : 'TM-技能机获取清单';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// 地区折叠行头（点击后下方展开该地区条目）；panel 用于区分 tm / keyitem 两个面板
function toolRegionHead(grp, idx, isTM) {
  const count = grp.items ? grp.items.length : 0;
  return '<button class="tool-region-head" data-region="' + idx + '" data-panel="' + (isTM ? 'tm' : 'keyitem') + '" aria-expanded="false"><span class="tool-region-name">' + esc(grp.region) + '</span><span class="tool-gen">第 ' + grp.gen + ' 世代</span><span class="tool-count">' + count + ' 项</span><span class="tool-arrow">▸</span></button>';
}

// 地区条目正文（默认折叠隐藏；keyitem 含二级分类 cat 子标题）
function toolRegionBody(grp, isTM) {
  let html = '<div class="tool-region-body hidden">';
  let catNow = null;
  (grp.items || []).forEach((it) => {
    if (!isTM && it.cat && it.cat !== catNow) { catNow = it.cat; html += '<div class="tool-cat">' + esc(it.cat) + '</div>'; }
    html += '<div class="tool-item"><b>' + esc(it.name) + '</b><p>' + esc(it.how) + '</p></div>';
  });
  return html + '</div>';
}

function toolRegionCard(grp, idx, isTM) {
  return '<div class="tool-region" data-region="' + idx + '" data-panel="' + (isTM ? 'tm' : 'keyitem') + '">' + toolRegionHead(grp, idx, isTM) + toolRegionBody(grp, isTM) + '</div>';
}

// 点击地区行头：在下方展开 / 收起该地区条目（同一面板内可展开多个）
function toggleToolRegion(panel, idx, head) {
  const host = $(panel === 'keyitem' ? '#toolKeyPanel' : '#toolTmPanel');
  const region = host && host.querySelector('.tool-region[data-region="' + idx + '"]');
  if (!region) return;
  const body = region.querySelector('.tool-region-body');
  const open = !body.classList.contains('hidden');
  body.classList.toggle('hidden', open);
  head.classList.toggle('open', !open);
  head.setAttribute('aria-expanded', String(!open));
}

function renderTools() {
  const D = window.TOOLS_DATA || {};
  const tm = (D.tm || []).slice().sort((a, b) => (a.gen || 0) - (b.gen || 0));
  const ki = (D.keyitem || []).slice().sort((a, b) => (a.gen || 0) - (b.gen || 0));
  const tmCount = tm.reduce((n, g) => n + (g.items ? g.items.length : 0), 0);
  const kiCount = ki.reduce((n, g) => n + (g.items ? g.items.length : 0), 0);
  $('#toolsStats').innerHTML = '<b>' + tmCount + '</b> 个技能机 · <b>' + kiCount + '</b> 个重要道具 · <b>' + (D.sources || []).length + '</b> 个来源';
  // 每个地区默认折叠，点击行头后下方展开
  $('#toolTmPanel').innerHTML = '<div class="tool-stack">' + tm.map((g, i) => toolRegionCard(g, i, true)).join('') + '</div>';
  $('#toolKeyPanel').innerHTML = '<div class="tool-stack">' + ki.map((g, i) => toolRegionCard(g, i, false)).join('') + '</div>';
  $('#toolsSource').innerHTML = '<span class="tool-source-label">数据来源</span>' + (D.sources || []).map((s) => '<a href="' + s.url + '" target="_blank" rel="noopener">' + esc(s.name) + '</a>').join('<span class="tool-sep">·</span>') + '<span class="tool-updated">更新于 ' + esc(D.updated || '') + '</span>';
  // 事件委托：点击任一地区行头 → 展开/收起
  $('#toolsView').addEventListener('click', (e) => {
    const head = e.target.closest('.tool-region-head');
    if (!head) return;
    e.preventDefault();
    toggleToolRegion(head.dataset.panel, head.dataset.region, head);
  });
  switchToolTab('tm');
}

// ---- 文档（左侧「文档」菜单：README / 知识图谱引擎 / 系统架构 / 开发指南 / 数据模型）----
let docsRendered = false;
const docsMarkdown = { readme: null, arch: null, arch2: null, dev: null, data: null };
// markdown 行内渲染：转义 + 粗体 / 行内代码 / 外链
function mdInline(s) {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}
// 完整 markdown 渲染：标题 / 表格 / 代码块 / 列表 / 引用 / 水平线 / 段落（含转义，杜绝注入）
function kbDocMd(text) {
  const lines = String(text == null ? '' : text).replace(/\r/g, '').split('\n');
  const out = [];
  let inCode = false, codeBuf = [];
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/^```/.test(ln)) {
      if (inCode) { out.push('<pre>' + esc(codeBuf.join('\n')) + '</pre>'); codeBuf = []; inCode = false; }
      else inCode = true;
      continue;
    }
    if (inCode) { codeBuf.push(ln); continue; }
    const s = ln.trim();
    if (!s) continue;
    if (/^-{3,}$/.test(s) || /^\*{3,}$/.test(s)) { out.push('<hr/>'); continue; }
    if (/^>\s?/.test(s)) { out.push('<blockquote>' + mdInline(s.replace(/^>\s?/, '')) + '</blockquote>'); continue; }
    const hm = s.match(/^(#{1,4})\s+(.*)$/);
    if (hm) { const lv = Math.min(hm[1].length, 3) + 1; out.push('<h' + lv + '>' + mdInline(hm[2]) + '</h' + lv + '>'); continue; }
    // 表格：| a | b | 表头 + | --- | --- | 分隔行
    if (/^\|/.test(ln) && i + 1 < lines.length && /^\|[\s:|-]+\|?$/.test(lines[i + 1].trim())) {
      const rows = [ln];
      let j = i + 2;
      while (j < lines.length && /^\|/.test(lines[j]) && lines[j].trim() !== '') { rows.push(lines[j]); j++; }
      const cells = (row) => row.split('|').slice(1, -1).map((c) => mdInline(c.trim()));
      const head = cells(rows[0]);
      out.push('<table><thead><tr>' + head.map((c) => '<th>' + c + '</th>').join('') + '</tr></thead><tbody>' +
        rows.map((r) => '<tr>' + cells(r).map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table>');
      i = j - 1;
      continue;
    }
    if (/^[-*•]\s+/.test(s)) { out.push('<li>' + mdInline(s.replace(/^[-*•]\s+/, '')) + '</li>'); continue; }
    if (/^\s*\d+[.、)]\s+/.test(s)) { out.push('<li>' + mdInline(s.replace(/^\s*\d+[.、)]\s+/, '')) + '</li>'); continue; }
    out.push('<p>' + mdInline(s) + '</p>');
  }
  if (inCode) out.push('<pre>' + esc(codeBuf.join('\n')) + '</pre>');
  // 连续 <li> 合并为单个 <ul>
  const grouped = [];
  for (const item of out) {
    if (/^<li>/.test(item) && grouped.length && /<li>/.test(grouped[grouped.length - 1])) grouped[grouped.length - 1] += item;
    else grouped.push(item);
  }
  return grouped.map((g) => (/^<li>/.test(g) ? '<ul>' + g + '</ul>' : g)).join('\n');
}
function switchDocTab(name) {
  document.querySelectorAll('#docsView .dex-tab').forEach((b) => b.classList.toggle('active', b.dataset.doctab === name));
  document.querySelectorAll('#docsSubmenu .side-sub').forEach((b) => b.classList.toggle('active', b.dataset.doctab === name));
  const DOC_TITLES = { readme: '项目说明（README）', arch: '知识图谱引擎', arch2: '系统架构', dev: '开发指南', data: '数据模型' };
  $('#docsViewTitle').textContent = DOC_TITLES[name] || '项目说明（README）';
  const shell = $('#docsShell');
  if (!shell) return;
  if (!window.docAPI) { shell.innerHTML = '<p class="view-tip">文档需在桌面版（Electron）中查看。</p>'; return; }
  const md = docsMarkdown[name];
  shell.innerHTML = md == null
    ? '<div class="kb-loading"><span></span> 加载文档…</div>'
    : '<div class="md-body">' + (md === '' ? '<p>（文档内容为空）</p>' : kbDocMd(md)) + '</div>';
}
async function renderDocs() {
  if (!window.docAPI) { switchDocTab('readme'); return; }
  try {
    const [r, a, a2, d, dt] = await Promise.all([
      window.docAPI.readDoc('readme'), window.docAPI.readDoc('arch'),
      window.docAPI.readDoc('arch2'), window.docAPI.readDoc('dev'), window.docAPI.readDoc('data')
    ]);
    docsMarkdown.readme = r && r.ok ? r.md : '';
    docsMarkdown.arch = a && a.ok ? a.md : '';
    docsMarkdown.arch2 = a2 && a2.ok ? a2.md : '';
    docsMarkdown.dev = d && d.ok ? d.md : '';
    docsMarkdown.data = dt && dt.ok ? dt.md : '';
    const _loaded = [r, a, a2, d, dt].filter((x) => x && x.ok).length;
    $('#docsStats').textContent = '已加载 ' + _loaded + ' 篇文档';
  } catch (err) { /* 保持空态 */ }
  switchDocTab('readme');
}

// ---- 问答（原版聊天流：气泡 + 打字机 + [n] 引用 + 来源折叠 + 内嵌子图）----
const KB_SG_COLOR = { pokemon: '#ffd166', move: '#6fb2ff', ability: '#24b47e', item: '#c792ea', place: '#f78fb3', type: '#e56b6f', theme: '#9ad0ec' };
const KB_SG_REL = { 属性: '#ff9f43', 特性: '#24b47e', 进化: '#ffd166', 相关: '#6fb2ff', 树果属性: '#c792ea' };

function kbAddMsg(role, html, cls) {
  const chat = $('#kbQaChat');
  const div = document.createElement('div');
  div.className = 'msg ' + role;
  div.innerHTML = '<div class="avatar">' + (role === 'user' ? '我' : '寶') + '</div><div class="bubble ' + (cls || '') + '">' + html + '</div>';
  chat.appendChild(div);
  chat.scrollTop = chat.scrollHeight;
  return div;
}

// 问答首屏欢迎语 + 常用问题快筛（点击即提问）
const KB_QUICK = ['猛火特性的效果？', '全开猛撞的效果？', '喷火龙的种族值总和？', '十万伏特的威力？'];
function kbWelcome() {
  if (!$('#kbQaChat') || $('#kbQaChat').children.length) return;
  const chips = KB_QUICK.map((q) => '<button class="kb-chip" data-q="' + esc(q) + '">' + esc(q) + '</button>').join('');
  kbAddMsg('bot',
    '<div class="welcome"><b>你好，我是知识库助手</b>' +
    '<p>本地离线知识库收录招式 / 特性 / 宝可梦 / 道具资料，试试这样问：</p>' +
    '<div class="kb-quick">' + chips + '</div></div>', 'welcome');
}

function kbSourceHTML(src) {
  if (!src || !src.length) return '';
  const items = src.map((s, i) => {
    const tag = s.local ? ' <b class="loc">本地</b>' : ' <span class="ext">百科</span>';
    const id = 'id="src-' + (i + 1) + '"';
    const attrs = s.local
      ? id + ' data-uid="' + esc(s.uid || s.doc || '') + '"'
      : id + ' href="' + esc(s.url || '#') + '" target="_blank" rel="noopener"';
    return '<a ' + attrs + '>[' + (i + 1) + '] ' + esc(s.title) + (s.sec ? ' · ' + esc(s.sec) : '') + ' (' + esc(s.cat) + ')' + tag + '</a>';
  }).join('');
  const allExt = src.every((s) => !s.local);
  const warn = allExt
    ? '<div class="extwarn">⚠ 本地知识库暂无相关内容，以下为在线搜索结果 —— 点击链接可跳转到神奇宝贝百科查看（外链需要联网）</div>'
    : '';
  return warn + '<details class="sources"><summary>来源 · ' + src.length + ' 条（本地优先 · 在线兜底）</summary>' + items + '</details>';
}

const KB_NRX = /\[(\d{1,2})\]/g;
function kbAnswerHTML(txt, src) {
  const nset = (src || []).map((_, i) => String(i + 1));
  let s = esc(txt)
    .replace(/\*\*(.+?)\*\*/g, (m, t) => '<strong>' + t + '</strong>')   // **粗体**
    .replace(/\*([^*]+)\*/g, (m, t) => '<i>' + t + '</i>')               // 成对单星号 -> 斜体
    .replace(/\*/g, '');                                                  // 残留 * 移除
  s = s.replace(/(https?:\/\/[^\s<>，。；！？、（）“”’『』、）】]+)/g, (u) => '<a href="' + u + '" target="_blank" rel="noopener">' + u + '</a>');
  s = s.replace(/\n/g, '<br>').replace(KB_NRX, (m, n) => (nset.includes(n) ? '<a class="cite" data-n="' + n + '">[' + n + ']</a>' : m));
  return s;
}
function kbSleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function kbTypeAnswer(el, text) {
  if (!text) { el.textContent = ''; return; }
  if (text.length <= 40) { el.textContent = text; return; }
  const step = Math.max(2, Math.round(text.length / 80));   // 约 80 tick 内打完
  let i = 0;
  while (i < text.length) {
    el.textContent = text.slice(0, i);
    el.style.cursor = '▍';
    i += step;
    await kbSleep(14);
  }
  el.textContent = text;
  el.style.cursor = '';
}
function kbSubgraphHTML(g) {
  if (!g || !g.nodes || !g.nodes.length) return '';
  return '<div class="subgraph"><div class="sgtitle">✨ 相关知识图谱（' + g.nodes.length + ' 节点 · ' + g.edges.length + ' 关系）</div>' +
    '<canvas></canvas><div class="sghint">拖拽移动 · 滚轮缩放 · 点击节点打开 · 绿环=本地知识库 · 灰点=百科外链</div></div>';
}
function kbRunSubgraph(canvas, g) {
  const N = g.nodes.length, ED = g.edges;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const ctx = canvas.getContext('2d');
  const pos = new Float32Array(N * 2);
  const seeds = [], others = [];
  g.nodes.forEach((n, i) => (n.seed ? seeds : others).push(i));
  const singleSeed = (seeds.length === 1);
  const R_in = 0.52, R_out = 1.08;
  const place = (arr, R) => {
    arr.forEach((i, k) => {
      const a = -Math.PI / 2 + (k + 0.5) * 6.283 / arr.length;
      pos[i * 2] = Math.cos(a) * R; pos[i * 2 + 1] = Math.sin(a) * R;
    });
  };
  if (singleSeed) { pos[seeds[0] * 2] = 0; pos[seeds[0] * 2 + 1] = 0; }
  else if (seeds.length) place(seeds, R_in);
  place(others, R_out);
  for (let it = 0; it < 70; it++) {
    for (let i = 0; i < N; i++) {
      let fx = 0, fy = 0;
      for (let j = 0; j < N; j++) {
        if (i === j) continue;
        const dx = pos[i * 2] - pos[j * 2], dy = pos[i * 2 + 1] - pos[j * 2 + 1];
        const d = Math.hypot(dx, dy) || 0.001;
        if (d < 0.34) { const f = (0.34 - d) / d * 0.22; fx += dx * f; fy += dy * f; }
      }
      pos[i * 2] += fx; pos[i * 2 + 1] += fy;
    }
  }
  const ringR = (i) => {
    if (singleSeed && i === seeds[0]) return 0;
    return g.nodes[i].seed ? R_in : R_out;
  };
  for (let i = 0; i < N; i++) {
    const d = Math.hypot(pos[i * 2], pos[i * 2 + 1]) || 0.0001;
    pos[i * 2] = pos[i * 2] / d * ringR(i); pos[i * 2 + 1] = pos[i * 2 + 1] / d * ringR(i);
  }
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (let i = 0; i < N; i++) {
    minX = Math.min(minX, pos[i * 2]); maxX = Math.max(maxX, pos[i * 2]);
    minY = Math.min(minY, pos[i * 2 + 1]); maxY = Math.max(maxY, pos[i * 2 + 1]);
  }
  const sc = Math.min(W / ((maxX - minX) || 1), H / ((maxY - minY) || 1)) * (N > 4 ? 0.9 : 1.2);
  const cxr = (maxX + minX) / 2, cyr = (maxY + minY) / 2;
  const baseX = (i) => pos[i * 2] - cxr, baseY = (i) => pos[i * 2 + 1] - cyr;
  const t = { x: 0, y: 0, k: 1 };
  const X = (i) => baseX(i) * sc * t.k + W / 2 + t.x;
  const Y = (i) => baseY(i) * sc * t.k + H / 2 + t.y;
  const K = Math.min(W, H) / Math.min(9, 1 + Math.sqrt(N)) * 0.9;
  const rNode = Math.max(6, Math.min(13, K / 3));
  const rImg = Math.max(10, Math.min(28, Math.round(rNode * 2)));
  const imgCache = {};
  const drawImg = (im, x, y, r) => {
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.clip();
    ctx.drawImage(im, x - r, y - r, r * 2, r * 2); ctx.restore();
  };
  const render = () => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    for (const e of ED) {
      ctx.beginPath(); ctx.moveTo(X(e.s), Y(e.s)); ctx.lineTo(X(e.t), Y(e.t));
      ctx.strokeStyle = KB_SG_REL[e.rel] || 'rgba(150,170,210,.45)';
      ctx.lineWidth = e.rel === '进化' ? 1.6 : 1; ctx.globalAlpha = 0.5; ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < N; i++) {
      const x = X(i), y = Y(i), n = g.nodes[i];
      ctx.beginPath(); ctx.arc(x, y, rNode, 0, 6.29);
      ctx.fillStyle = KB_SG_COLOR[n.cat] || '#9aa7bd';
      ctx.globalAlpha = n.seed ? 1 : 0.45; ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = n.local ? 2.5 : 1; ctx.strokeStyle = n.local ? '#22c55e' : 'rgba(255,255,255,.35)';
      if (!n.local) ctx.setLineDash([3, 3]);
      ctx.stroke(); ctx.setLineDash([]);
      if (n.local) {
        ctx.beginPath(); ctx.arc(x, y, rNode + 3, 0, 6.29);
        ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(34,197,94,.45)'; ctx.stroke();
      }
      if (n.cat === 'pokemon' && n.image) {
        const src = 'kb/' + String(n.image).replace(/^kb\//, '');
        const im = imgCache[src] || (imgCache[src] = new Image());
        if (!('_loaded_hooked' in im)) { im._loaded_hooked = 1; im.onload = () => { render(); }; im.src = src; }
        if (im.complete && im.naturalWidth > 0) drawImg(im, x, y, rImg);
      } else {
        ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = (n.cat === 'type' ? 'bold ' : '') + '10px sans-serif';
        ctx.textAlign = 'center'; ctx.fillText(n.name.slice(0, 2), x, y + 3.5); ctx.textAlign = 'left';
      }
    }
  };
  render();
  // 交互: 拖拽平移 / 滚轮缩放 / 点击节点打开（本地文档走 openKbDoc，外链走系统浏览器）
  // 注意：pointerup 在 click 之前触发，拖拽结束后 drag 已置空，故单独用 dMoved 标记“发生过拖动”，
  // 避免拖动松手落点在节点上时被误判为点击而打开节点。
  let drag = null, dMoved = 0;
  canvas.onpointerdown = (e) => { drag = { x: e.clientX, y: e.clientY }; dMoved = 0; canvas.classList.add('dragging'); };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4) dMoved = 1;
    t.x += e.clientX - drag.x; t.y += e.clientY - drag.y;
    drag = { x: e.clientX, y: e.clientY }; render();
  };
  canvas.onpointerup = () => { drag = null; canvas.classList.remove('dragging'); };
  canvas.onpointerleave = () => { drag = null; canvas.classList.remove('dragging'); };
  canvas.onwheel = (e) => {
    e.preventDefault();
    const f = e.deltaY < 0 ? 1.12 : 0.89;
    const rc = canvas.getBoundingClientRect();
    const mx = e.clientX - rc.left, my = e.clientY - rc.top;
    const wx = (mx - t.x - W / 2) / t.k, wy = (my - t.y - H / 2) / t.k;
    t.k *= f;
    t.x = mx - wx * t.k - W / 2; t.y = my - wy * t.k - H / 2;
    render();
  };
  canvas.onclick = (e) => {
    if (drag || dMoved) return;
    const rc = canvas.getBoundingClientRect();
    const mx = e.clientX - rc.left, my = e.clientY - rc.top;
    for (let i = 0; i < N; i++) {
      if (Math.hypot(mx - X(i), my - Y(i)) <= ((g.nodes[i].image ? rImg : rNode) + 4)) {
        const u = g.nodes[i].url || '';
        if (u.indexOf('doc?uid=') === 0) {
          let uid = u.split('uid=')[1] || '';
          try { uid = decodeURIComponent(uid); } catch (err) { /* keep */ }
          openKbDoc(uid);
        } else if (u.indexOf('typeview?name=') === 0) {
          let nm = u.split('name=')[1] || '';
          try { nm = decodeURIComponent(nm); } catch (err) { /* keep */ }
          switchKbTab('graph');
          kbLocate(nm);
        } else if (/^https?:\/\//.test(u)) {
          if (window.kbAPI && window.kbAPI.openExternal) window.kbAPI.openExternal(u);
          else window.open(u, '_blank');
        }
        break;
      }
    }
  };
}
async function kbAsk() {
  const q = $('#kbQaInput').value.trim();
  if (!q || kbQaBusy) return;
  kbQaBusy = true;
  $('#kbQaBtn').disabled = true;
  $('#kbQaInput').value = '';
  kbAddMsg('user', esc(q));
  const typing = kbAddMsg('bot', '<b class="loading-dots"><i></i><i></i><i></i></b>正在检索本地知识库并生成回答…', 'typing');
  try {
    const r = await window.kbAPI.qa(q);
    const bubble = typing.querySelector('.bubble');
    bubble.classList.remove('typing');
    bubble.innerHTML = '';
    const ansText = r.answer || '本地知识库与在线百科均未找到相关内容，可换个更准确的关键词；\n或直接在神奇宝贝百科中搜索：' +
      'https://wiki.52poke.com/index.php?search=' + encodeURIComponent(q);
    const ansDiv = document.createElement('div');
    ansDiv.className = 'ans';
    bubble.appendChild(ansDiv);
    await kbTypeAnswer(ansDiv, ansText);
    ansDiv.innerHTML = kbAnswerHTML(ansText, r.sources || []);
    const frag = document.createElement('div');
    frag.innerHTML = kbSourceHTML(r.sources || []) + kbSubgraphHTML(r.graph);
    bubble.appendChild(frag);
    const cvs = frag.querySelector('.subgraph canvas');
    if (cvs) requestAnimationFrame(() => kbRunSubgraph(cvs, r.graph));
    typing.scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    typing.querySelector('.bubble').innerHTML = '请求失败：' + esc((err && err.message) || err);
  }
  kbQaBusy = false;
  $('#kbQaBtn').disabled = false;
}

// ---- 检索与文档详情 ----
async function kbSearch() {
  const q = $('#kbSearchInput').value.trim();
  if (!q || kbSearchBusy) return;
  kbSearchBusy = true;
  $('#kbSearchBtn').disabled = true;
  $('#kbDocBox').classList.add('hidden');
  $('#kbSearchResult').classList.remove('hidden');
  $('#kbSearchResult').innerHTML = '<div class="kb-loading"><span></span> 搜索中…</div>';
  try {
    const hits = await window.kbAPI.search(q, 12);
    const box = $('#kbSearchResult');
    if (!hits.length) { box.innerHTML = '<div class="kb-error">没有找到相关条目，试试别的关键词</div>'; return; }
    box.innerHTML = '<div class="kb-src-title">共 ' + hits.length + ' 条命中（点击卡片查看文档）</div><div class="kb-grid">' + hits.map((h, i) => {
      const typeTag = (h.meta && h.meta.types && h.meta.types.length) ? '<span class="kb-card-types">' + esc(h.meta.types.join('/')) + '</span>' : '';
      return '<button class="kb-card" data-uid="' + esc(h.doc) + '"><div class="kb-card-top"><b>#' + (i + 1) + '</b>' + typeTag + '<span class="kb-card-cat">' + esc(h.cat || '') + '</span></div><div class="kb-card-title">' + esc(h.title) + '</div><div class="kb-card-sec">' + esc(h.sec || '') + '</div><div class="kb-card-sn">' + esc(h.snippet || '') + '</div><div class="kb-card-score">相关度 ' + h.score + '</div></button>';
    }).join('') + '</div>';
    box.querySelectorAll('.kb-card').forEach((el) => { el.onclick = () => openKbDoc(el.dataset.uid); });
  } catch (err) {
    $('#kbSearchResult').innerHTML = '<div class="kb-error">搜索失败：' + esc((err && err.message) || err) + '</div>';
  }
  kbSearchBusy = false;
  $('#kbSearchBtn').disabled = false;
}
function kbDocBack() {
  $('#kbDocBox').classList.add('hidden');
  $('#kbSearchResult').classList.remove('hidden');
}
// 文档 HTML 组装（问答 / 检索 / 图谱抽屉共用）
function kbDocHtml(d) {
  let html = '<div class="kb-doc-head"><span class="kb-doc-cat">' + esc(d.catCn || '') + '</span><h2>' + esc(d.title) + '</h2>' + (d.tags && d.tags.length ? '<div class="kb-doc-tags">' + d.tags.map((t) => '<span>' + esc(t) + '</span>').join('') + '</div>' : '') + '</div>';
  html += kbFixImg(d.imgHtml || '');
  html += d.statHtml || '';
  html += '<div class="kb-doc-body">' + (d.bodyHtml || '<p>（无正文）</p>') + '</div>';
  if (d.url) html += '<p class="kb-doc-src">原文：' + esc(d.url) + '</p>';
  return html;
}
// 按 uid（"cat::名字"，同图谱节点 id 与 kb-index docs 键）查找图谱节点下标
function kbNodeIndexByUid(uid) {
  const g = kbGraphData;
  if (!g || !g.nodes) return -1;
  const q = String(uid || '');
  for (let i = 0; i < g.nodes.length; i++) if (g.nodes[i].id === q) return i;
  return -1;
}
// 文档内部链接绑定：doc?uid= 在图谱上下文内接力打开，https 走系统浏览器
function kbBindDocLinks(host) {
  if (!host) return;
  host.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href') || '';
    a.onclick = (e) => {
      e.preventDefault();
      if (/^doc\?uid=/.test(href)) {
        let uid = href.split('uid=')[1] || '';
        try { uid = decodeURIComponent(uid); } catch (err) { /* keep */ }
        const idx = kbNodeIndexByUid(uid);
        // 处于图谱页且抽屉可见 → 在图谱内接力显示；否则走检索页文档
        const gp = $('#kbGraphPanel');
        const dr = $('#kbGdDrawer');
        if (idx >= 0 && gp && !gp.classList.contains('hidden') && dr && !dr.classList.contains('hidden')) kbShowNodeDoc(idx);
        else openKbDoc(uid);
      } else if (/^https?:/.test(href)) {
        if (window.kbAPI && window.kbAPI.openExternal) window.kbAPI.openExternal(href);
        else window.open(href);
      }
    };
  });
}
async function openKbDoc(uid) {
  if (!window.kbAPI) return;
  // 文档面板位于「检索」tab：其他 tab 触发时自动切换到检索视图
  if ($('#kbSearchPanel') && $('#kbSearchPanel').classList.contains('hidden')) switchKbTab('search');
  $('#kbSearchResult').classList.add('hidden');
  const box = $('#kbDocBox');
  box.classList.remove('hidden');
  $('#kbDocBody').innerHTML = '<div class="kb-loading"><span></span> 加载文档…</div>';
  let d;
  try { d = await window.kbAPI.doc(uid); } catch (err) { d = null; }
  if (!d) { $('#kbDocBody').innerHTML = '<div class="kb-error">未找到该文档：' + esc(uid) + '</div>'; return; }
  $('#kbDocBody').innerHTML = kbDocHtml(d);
  kbBindDocLinks($('#kbDocBody'));
}
// 图谱内查看文档：点击图谱节点时留在图谱页，文档展示在右侧抽屉（不再强制跳回检索 tab）
async function kbShowNodeDoc(i) {
  const box = kbGdShow();
  if (!box || !kg || i < 0) return;
  const n = kg.nodes[i];
  box.classList.add('kb-gd-wide');
  box.innerHTML = '<button class="kb-gd-back" id="kbGdBack" title="返回详情">‹</button><button class="kb-gd-close" title="关闭">×</button><div class="kb-gd-doc" id="kbGdDocBody"><div class="kb-gd-doc-load">加载文档…</div></div>';
  const back = $('#kbGdBack');
  if (back) back.onclick = () => kbShowNodeInfo(i);
  const c = box.querySelector('.kb-gd-close');
  if (c) c.onclick = kbGdHide;
  let d;
  try { d = await window.kbAPI.doc(String(n.id)); } catch (err) { d = null; }
  const body = $('#kbGdDocBody');
  if (!body) return;
  if (!d) { body.innerHTML = '<div class="kb-error">未找到该文档：' + esc(n.id) + '</div>'; return; }
  body.innerHTML = kbDocHtml(d);
  kbBindDocLinks(body);
}

// ---- 知识图谱 · 原版全量引擎（分区布局，全部节点一次显示） ----
const KG_CAT_CN = { pokemon: '宝可梦', move: '招式', ability: '特性', item: '道具', place: '地点', type: '属性', theme: '主题' };
const KG_CAT_COLOR = { type: '#f87171', pokemon: '#60a5fa', move: '#4ade80', ability: '#fb923c', item: '#c084fc', place: '#facc15' };
const KG_REL_COLOR = { 属性: 'rgba(248,113,113,.65)', 特性: 'rgba(251,146,60,.65)', 招式: 'rgba(74,222,128,.65)', 进化: 'rgba(96,165,250,.75)', 树果属性: 'rgba(74,222,128,.65)', 相关: 'rgba(150,170,210,.55)' };
const KG_TYPE_COLOR = { '一般': '#a8a878', '火': '#f08030', '水': '#6890f0', '电': '#f8d030', '草': '#78c850', '冰': '#98d8d8', '格斗': '#c03028', '毒': '#a040a0', '地面': '#e0c068', '飞行': '#a890f0', '超能力': '#f85888', '虫': '#a8b820', '岩石': '#b8a038', '幽灵': '#705898', '龙': '#7038f8', '恶': '#705848', '钢': '#b8b8d0', '妖精': '#ee99ac' };
const KG_TYPE_NAMES = ['一般', '火', '水', '电', '草', '冰', '格斗', '毒', '地面', '飞行', '超能力', '虫', '岩石', '幽灵', '龙', '恶', '钢', '妖精'];
function kgIsType(n) { return n.cat === 'type'; }
function kgMainType(n) { const t = (n.info && n.info['类型']) || []; const v = Array.isArray(t) ? t[0] : t; return v && KG_TYPE_COLOR[v] ? v : null; }
function kgNodeColor(n) { if (kgIsType(n)) return KG_TYPE_COLOR[n.name] || KG_CAT_COLOR.type; const mt = kgMainType(n); if (mt) return KG_TYPE_COLOR[mt]; return KG_CAT_COLOR[n.cat] || '#9aa7bd'; }
function kgNodeR(i) { const d = kg.deg[i] || 0; return kgIsType(kg.nodes[i]) ? 12 : Math.max(3, Math.min(9, 4 + Math.log2(d + 1))); }
// 通用弧形打包: 在扇形内按同心环放置 count 个点
function ringPlacement(count, a0, aspan, rmin, rmax) {
  const res = []; const spacing = 34; let r = rmin;
  while (res.length < count && r <= rmax) {
    const arc = Math.max(8, aspan * r);
    const per = Math.max(1, Math.floor(arc / spacing));
    const here = Math.min(per, count - res.length);
    for (let j = 0; j < here; j++) res.push([a0 + aspan * ((j + 0.5) / per), r]);
    r += spacing * 0.95;
  }
  let guard = 0;
  while (res.length < count && guard++ < count * 2) res.push([a0 + Math.random() * aspan, rmin + Math.random() * (rmax - rmin)]);
  return res;
}
function kgAssignHome() {
  const groups = {};
  kg.nodes.forEach((n, i) => { const k = n.cat + (kgMainType(n) ? (':' + kgMainType(n)) : ''); (groups[k] = groups[k] || []).push(i); });
  // 1) 类型节点: 中央双环错开半格, 中心留白
  const typeIds = groups['type'] || [];
  if (typeIds.length) {
    const half = Math.ceil(typeIds.length / 2);
    typeIds.slice(0, half).forEach((id, k) => { const a = -Math.PI / 2 + (k + 0.5) * Math.PI * 2 / half; kgPos[id] = [Math.cos(a) * 54, Math.sin(a) * 54]; });
    const rest = typeIds.length - half;
    if (rest) typeIds.slice(half).forEach((id, k) => { const a = -Math.PI / 2 + Math.PI / half + (k + 0.5) * Math.PI * 2 / rest; kgPos[id] = [Math.cos(a) * 92, Math.sin(a) * 92]; });
  }
  // 2) 宝可梦: 按主属性 18 扇区, 半径 190..430
  KG_TYPE_NAMES.forEach((t, i) => {
    const ids = groups['pokemon:' + t] || []; if (!ids.length) return;
    const a0 = -Math.PI / 2 + i * Math.PI * 2 / KG_TYPE_NAMES.length;
    const span = Math.PI * 2 / KG_TYPE_NAMES.length * 0.88;
    const pts = ringPlacement(ids.length, a0, span, 190, 430);
    ids.forEach((id, k) => { kgPos[id] = [Math.cos(pts[k][0]) * pts[k][1], Math.sin(pts[k][0]) * pts[k][1]]; });
  });
  const pkLeft = groups['pokemon:null'] || [];
  if (pkLeft.length) { const pts = ringPlacement(pkLeft.length, -Math.PI / 2, Math.PI * 2, 190, 430); pkLeft.forEach((id, k) => { kgPos[id] = [Math.cos(pts[k][0]) * pts[k][1], Math.sin(pts[k][0]) * pts[k][1]]; }); }
  // 3) 招式/特性/道具/地点: 四象限, 半径 480..760
  const quads = [['move', 0, Math.PI / 2], ['ability', Math.PI / 2, Math.PI], ['item', Math.PI, Math.PI * 1.5], ['place', Math.PI * 1.5, Math.PI * 2]];
  for (const [cat, a0, a1] of quads) {
    const ids = groups[cat] || []; if (!ids.length) continue;
    const pts = ringPlacement(ids.length, a0, a1 - a0, 480, 760);
    ids.forEach((id, k) => { kgPos[id] = [Math.cos(pts[k][0]) * pts[k][1], Math.sin(pts[k][0]) * pts[k][1]]; });
  }
  // 4) 兜底: 其余分类(如 theme)环形均匀分布, 避免堆叠在原点
  const leftover = [];
  kg.nodes.forEach((n, i) => { if (kgPos[i][0] === 0 && kgPos[i][1] === 0) leftover.push(i); });
  if (leftover.length) {
    const pts = ringPlacement(leftover.length, -Math.PI / 2, Math.PI * 2, 500, 760);
    leftover.forEach((id, k) => { kgPos[id] = [Math.cos(pts[k][0]) * pts[k][1], Math.sin(pts[k][0]) * pts[k][1]]; });
  }
}
function kgLayout(iters) {
  // 热点缓存: 内联 loop 避免对 edges 的迭代器/解构开销; edgeK 略上调以在更少迭代里收敛
  const edgeK = 0.12, homeK = 0.05, edges = kg.edges, pos = kgPos, home = kgHome, N = pos.length;
  for (let it = 0; it < iters; it++) {
    for (let k = 0; k < edges.length; k++) {
      const e = edges[k], a = pos[e.source], b = pos[e.target];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const d = Math.sqrt(dx * dx + dy * dy) || 1, f = edgeK * (d > 30 ? 30 / d : 1);
      a[0] += dx / d * f; a[1] += dy / d * f; b[0] -= dx / d * f; b[1] -= dy / d * f;
    }
    for (let i = 0; i < N; i++) { pos[i][0] += (home[i][0] - pos[i][0]) * homeK; pos[i][1] += (home[i][1] - pos[i][1]) * homeK; }
  }
}
function kgInitLayout() { kgPos = kg.nodes.map(() => [0, 0]); kgAssignHome(); kgHome = kgPos.map(p => [p[0], p[1]]); kgLayout(80); kgOrder = null; kgClustCache = null; kgLayoutGen++; kgWarmEdgeGrid(); }
function kgSetup() {
  if (kg) return;
  const g = kbGraphData;
  if (!g || !g.nodes) return;
  kg = { nodes: g.nodes, edges: g.edges, adj: Array.from({ length: g.nodes.length }, () => []), deg: new Array(g.nodes.length).fill(0) };
  for (const e of g.edges) { kg.adj[e.source].push([e.target, e.rel]); kg.adj[e.target].push([e.source, e.rel]); kg.deg[e.source]++; kg.deg[e.target]++; }
  kgPick = kg.nodes.findIndex(n => n.name === '皮卡丘');
  kgHover = -1; kgMode = 'part'; kgSubSet = null; kgSubDepth = 1; kgFilterNode.clear(); kgFilterRel.clear(); kgDegCut = 1; kgImgCache = {}; kgImgSpr = {};
  kgFilterVer++; kgAnchored.clear(); kgDragNode = -1; kgForceReq++;
  kgP3 = []; kgCam = { rx: -0.55, ry: 0.45, dist: 1150 }; kgD3Ord = null; kgD3OrdFp = '';
  kgRelCount = {}; kg.edges.forEach(e => { kgRelCount[e.rel] = (kgRelCount[e.rel] || 0) + 1; });
  kgCatCount = {}; g.nodes.forEach(n => { kgCatCount[n.cat] = (kgCatCount[n.cat] || 0) + 1; });
  kgInitLayout();
  kgUpdateDegSlider();
  kgBuildFilters();
  const st = $('#kgStat'); if (st) st.textContent = kg.nodes.length + ' 节点 · ' + kg.edges.length + ' 边';
  kgFitAll();
   // 画布若已可见则视为已适配；若当时隐藏(默认问答页)，首次切到图谱页时再适配
   kgFitInit = $('#kbGraphCanvas').parentElement.clientWidth > 0;
   kgTouched = false;
  kbRedraw();
  if (kgPick < 0) kgPick = 0;
  kbShowNodeInfo(kgPick);
}
// 聚焦子图: BFS 取 1/2 跳邻域 + 环形扇区分层布局(全量索引集)
function kgBuildSub() {
  const c = kgPick < 0 ? 0 : kgPick;
  const depth = kgSubDepth, dist = [new Set([c])];
  for (let d = 1; d <= depth; d++) {
    dist[d] = new Set();
    for (const i of dist[d - 1]) for (const [e] of kg.adj[i]) if (!dist[d].has(e) && !dist.slice(0, d).some(s => s.has(e))) dist[d].add(e);
  }
  kgSubSet = new Set(); dist.forEach(s => s.forEach(i => kgSubSet.add(i)));
  kgPos = kg.nodes.map(() => [0, 0]);
  kgPos[c] = [0, 0];
  const bands = [];
  if (dist[1] && dist[1].size) bands.push({ set: dist[1], r0: 200 });
  if (depth >= 2 && dist[2] && dist[2].size) bands.push({ set: dist[2], r0: 440 });
  bands.forEach(gr => {
    const pts = ringPlacement(gr.set.size, -Math.PI / 2, Math.PI * 2, gr.r0, gr.r0 + 180);
    [...gr.set].forEach((i, k) => { kgPos[i] = [Math.cos(pts[k][0]) * pts[k][1], Math.sin(pts[k][0]) * pts[k][1]]; });
  });
  for (let it = 0; it < 40; it++) {
    for (const i of [...kgSubSet]) {
      const a = kgPos[i];
      for (const [e] of kg.adj[i]) {
        const b = kgPos[e], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, f = 0.10 * Math.min(1, 240 / d);
        a[0] += dx / d * f; a[1] += dy / d * f; b[0] -= dx / d * f; b[1] -= dy / d * f;
      }
    }
  }
  kgHome = kgPos.map(p => [p[0], p[1]]);
  kgOrder = null; kgClustCache = null;
  kgLayoutGen++;
  kgWarmEdgeGrid();
  kgFitAll();
}
function kbFindCenter(name) {
  const g = kbGraphData;
  if (!g || !g.nodes) return null;
  const q = String(name || '').trim();
  if (!q) return null;
  const lq = q.toLowerCase();
  for (let i = 0; i < g.nodes.length; i++) {
    const n = g.nodes[i];
    if (n.name === q || n.id === q || (n.id && n.id.split('::')[1] === q)) return i;
  }
  let best = -1;
  for (let i = 0; i < g.nodes.length; i++) {
    const n = g.nodes[i];
    if ((n.name && n.name.toLowerCase().includes(lq)) || (n.id && n.id.toLowerCase().includes(lq))) {
      const ln = (n.name || '').length;
      if (best < 0 || ln < (g.nodes[best].name || '').length) best = i;
    }
  }
  return best < 0 ? null : best;
}
function kbLocate(name) {
  const i = kbFindCenter(name);
  const drawer = kbGdShow();
  if (i == null || i < 0) {
    drawer.innerHTML = '<div class="kb-gd-title">未找到「' + esc(name || '') + '」</div><p>试试宝可梦名、招式名、特性名、道具名、地点名或属性名（如 水 / 电）。</p>';
    return;
  }
  if (kg) {
    kgPick = i; kgTouched = true;
    if (kgMode === 'sub') kgBuildSub();
    else kgFocusAt(i);
    kbRedraw();
  }
  kbShowNodeInfo(i);
}
function kgFocusAt(i) {   // 居中放大到节点
  kgView.k = Math.max(kgView.k, 1.2);
  kgView.x = -kgPos[i][0]; kgView.y = -kgPos[i][1];
}
// 视口自动适配: 缩放平移使当前可见节点完整显示在画布内
function kgFitAll() {
  if (!kg || !kgPos.length) return;
  const { w, h } = kbGraphW2S();
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  const list = kgMode === 'sub' ? [...kgSubSet] : kgPos.map((_, i) => i);
  for (const i of list) {
    if (kgMode === 'part' && (!kgNodeVisible(i) || kgPos[i][0] === 0 && kgPos[i][1] === 0 && i !== kgPick)) continue;
    minX = Math.min(minX, kgPos[i][0]); maxX = Math.max(maxX, kgPos[i][0]);
    minY = Math.min(minY, kgPos[i][1]); maxY = Math.max(maxY, kgPos[i][1]);
  }
  if (minX === 1e9) return;
  const spanX = Math.max(maxX - minX, 60), spanY = Math.max(maxY - minY, 60);
  kgView.k = Math.max(0.05, Math.min((w - 80) / spanX, (h - 80) / spanY, 1.5));
  kgView.x = -(minX + maxX) / 2; kgView.y = -(minY + maxY) / 2;
}
function kbGdShow() { const b = $('#kbGdDrawer'); if (b) b.classList.remove('hidden'); return b; }
function kbGdHide() { const b = $('#kbGdDrawer'); if (b) b.classList.add('hidden'); }
const KB_CAT_COLOR = KG_CAT_COLOR;   // 兼容旧引用
const KB_CAT_CN = KG_CAT_CN;
let kgCW = 800, kgCH = 520;          // 画布尺寸缓存
function sxP(p) { return (p[0] + kgView.x) * kgView.k + kgCW / 2; }
function syP(p) { return (p[1] + kgView.y) * kgView.k + kgCH / 2; }
function kgReqDraw() { if (kgRaf) return; kgRaf = true; requestAnimationFrame(() => { kgRaf = false; kbRedraw(); }); }
function kgLofiOn() { kgLofi = true; if (kgLoT) clearTimeout(kgLoT); }
function kgLofiOff() { if (kgLoT) clearTimeout(kgLoT); kgLoT = setTimeout(() => { kgLofi = false; kbRedraw(); }, 160); }
// 节点可见性: sub 视图范围 + 度数裁剪 + 分类过滤
function kgNodeVisible(i) {
  if (kgMode === 'sub' && kgSubSet && !kgSubSet.has(i)) return false;
  if (kgDegCut > 1 && kg.deg[i] < kgDegCut) return false;
  if (kgFilterNode.has(kg.nodes[i].cat)) return false;
  return true;
}
function kgFocusSet() {
  const f = kgPick >= 0 ? kgPick : kgHover;
  if (f < 0) return null;
  const s = new Set([f]);
  for (const [a] of kg.adj[f]) s.add(a);
  return s;
}
const KG_DIM = 0.12;
function kgClusterMode() { return kgMode !== 'sub' && kgView.k < 0.6 && kg.nodes.length > 200; }
let kgClustCache = null;     // 聚合簇缓存(世界坐标网格): 缩放/过滤变化才重建, 平移直接复用
function kgBuildClusters() {
  const cellW = 80 / kgView.k;   // 屏幕 80px 对应的世界宽度 -> k 不变时网格稳定
  if (!kgClustCache || kgClustK !== kgView.k || kgClustVer !== kgFilterVer) {
    const map = new Map();
    for (let i = 0; i < kg.nodes.length; i++) {
      if (!kgNodeVisible(i)) continue;
      const p = kgPos[i];
      const gx = Math.floor(p[0] / cellW), gy = Math.floor(p[1] / cellW);
      const key = gx + ',' + gy + ':' + kg.nodes[i].cat;
      let c = map.get(key);
      if (!c) { c = { cat: kg.nodes[i].cat, x: 0, y: 0, count: 0, first: i, gx, gy }; map.set(key, c); }
      c.x += p[0]; c.y += p[1]; c.count++;
    }
    kgClustCache = [];
    for (const c of map.values()) { c.x /= c.count; c.y /= c.count; kgClustCache.push(c); }
    kgClustK = kgView.k; kgClustVer = kgFilterVer;
  }
  kgClusters = kgClustCache;
  return kgClusters;
}
function kgDrawClusters(ctx) {
  for (const c of kgClusters) {
    const x = sxP([c.x, c.y]), y = syP([c.x, c.y]);
    if (x < -50 || x > kgCW + 50 || y < -50 || y > kgCH + 50) continue;
    const base = kgNodeColor(kg.nodes[c.first]);
    const r = Math.min(44, 10 + Math.sqrt(c.count) * 2.6);
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = base;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold ' + (c.count > 99 ? 10 : 12) + 'px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(c.count, x, y + 4); ctx.textAlign = 'left';
    ctx.globalAlpha = 1;
  }
}
function kgDrawStars(ctx) {
  const t = Date.now() / 60000;
  for (let i = 0; i < 90; i++) {
    const x = (i * 97.3 + 13) % kgCW, y = (i * 53.7 + t * 6) % kgCH, r = ((i * 7) % 10 < 2) ? 1.3 : 0.7;
    const tw = 0.45 + 0.55 * Math.abs(Math.sin(t * 2 + i * 1.7));
    ctx.fillStyle = 'rgba(150,180,255,' + (0.10 + 0.14 * tw) + ')';
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fill();
  }
}
function kbGraphW2S() {
  const wrap = $('#kbGraphCanvas').parentElement;
  kgCW = wrap.clientWidth || 800; kgCH = wrap.clientHeight || 520;
  return { w: kgCW, h: kgCH };
}
function kbRedraw() {
  const cv = $('#kbGraphCanvas');
  if (!cv) return;
  const wrap = cv.parentElement;
  const dpr = window.devicePixelRatio || 1;
  kgCW = wrap.clientWidth || 800; kgCH = wrap.clientHeight || 520;
  if (cv.width !== Math.round(kgCW * dpr) || cv.height !== Math.round(kgCH * dpr)) { cv.width = Math.round(kgCW * dpr); cv.height = Math.round(kgCH * dpr); }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, kgCW, kgCH);
  if (!kg || !kgPos.length) return;
  if (kgMode === '3d') { kgDraw3D(ctx); return; }   // 3D 球面视图走独立绘制
  // 星空渐变背景(画布尺寸不变时复用, 避免每帧重建)
  if (!kgBgGrad || kgBgCW !== kgCW || kgBgCH !== kgCH) {
    kgBgGrad = ctx.createRadialGradient(kgCW / 2, kgCH * 0.4, 0, kgCW / 2, kgCH * 0.4, Math.max(kgCW, kgCH) * 0.9);
    kgBgGrad.addColorStop(0, '#131c3a'); kgBgGrad.addColorStop(1, '#0b1020');
    kgBgCW = kgCW; kgBgCH = kgCH;
  }
  ctx.fillStyle = kgBgGrad; ctx.fillRect(0, 0, kgCW, kgCH);
  kgDrawStars(ctx);
  // 低缩放聚合: 只画聚合圆(世界坐标网格缓存, 平移不重建)
  if (kgClusterMode()) { kgBuildClusters(); kgDrawClusters(ctx); return; }
  kgClusters = null;
  const focus = kgFocusSet();
  // ---- 每帧预计算: 可见位图 / 节点颜色 / 屏幕投影(避免逐边调用函数与解构) ----
  const N = kg.nodes.length;
  kgVis = new Int8Array(N); kgCol = new Array(N);
  const MARGIN = 60;
  for (let i = 0; i < N; i++) {
    kgVis[i] = kgNodeVisible(i) ? 1 : 0;
    kgCol[i] = kgNodeColor(kg.nodes[i]);
  }
  const px = new Float32Array(N), py = new Float32Array(N), pos = kgPos, vx = kgView.x, vy = kgView.y, vk = kgView.k;
  const cx0 = kgCW / 2, cy0 = kgCH / 2;
  for (let i = 0; i < N; i++) { px[i] = (pos[i][0] + vx) * vk + cx0; py[i] = (pos[i][1] + vy) * vk + cy0; }
  // ---- 边 + 节点基座 → 渲染进离屏静态层; 视口/内容未变时下一帧直接 blit 复用 ----
  const layerKey = [kgCW, kgCH, kgLayoutGen, kgFilterVer, vk.toFixed(4), vx.toFixed(2), vy.toFixed(2), focus ? 1 : 0, kgLofi ? 1 : 0, kgImgVer].join('|');
  let layer = kgLayerCv;
  if (layer && layer.width === cv.width && layer.height === cv.height && layerKey === kgLayerKey) {
    ctx.drawImage(layer, 0, 0, layer.width, layer.height);   // 静态内容零重建 blit
    kgDrawOverlay(ctx);
    return;
  }
  if (!layer) { try { layer = document.createElement('canvas'); kgLayerCv = layer; } catch (e) { layer = null; } }
  if (!layer) { ctx.drawImage(layer || cv, 0, 0); return; }
  if (layer.width !== cv.width || layer.height !== cv.height) { layer.width = cv.width; layer.height = cv.height; }
  const lctx = layer.getContext('2d');
  lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  lctx.clearRect(0, 0, kgCW, kgCH);
  lctx.lineCap = 'round';
  // ---- 边: 放大后视野覆盖小 → 走世界坐标网格(缓存 Path2D, 免每帧重建路径); 否则全量遍历批处理 ----
  const edges = kg.edges, vis = kgVis, filtRel = kgFilterRel, col = kgCol;
  const x0m = -MARGIN, y0m = -MARGIN, x1m = kgCW + MARGIN, y1m = kgCH + MARGIN;
  const fancy = vk > 1.15;
  kgDrawEdgesLayer(lctx, edges, vis, col, px, py, focus, fancy, x0m, y0m, x1m, y1m);
  // ---- 节点基座(按 y 序; 选中环/标签/锚定等动态元素由 kgDrawOverlay 绘制) ----
  if (!kgOrder) kgOrder = kg.nodes.map((_, i) => i).sort((a, b) => kgPos[a][1] - kgPos[b][1]);
  const order = kgOrder;
  for (let oi = 0; oi < order.length; oi++) {
    const i = order[oi];
    if (!vis[i]) continue;
    const x = px[i], y = py[i];
    if (x < -24 || x > kgCW + 24 || y < -24 || y > kgCH + 24) continue;
    const sel = (i === kgPick || i === kgHover);
    let dim = false;
    if (focus && !sel && !focus.has(i)) dim = true;
    if (dim && kgLofi) continue;
    kgDrawNode(lctx, i, x, y, false, dim);
  }
  kgLayerKey = layerKey;
  ctx.drawImage(layer, 0, 0, layer.width, layer.height);
  kgDrawOverlay(ctx);
}
// ---- 边世界坐标网格(v1.5.7): 布局后边位置固定, 按格子 x 关系缓存世界坐标 Path2D ----
// 视口放大时只 stroke 落在视口内的格子, 免去每帧全量遍历 88292 边与重建成万段路径。
// 布局/过滤变化后异步预热(kgWarmEdgeGrid), 预热未完成前 kgEnsureEdgeGrid 返回 false → 本帧回退全量批处理。
function kgEnsureEdgeGrid() {
  if (kgEdgeGrid && kgGridGen === kgLayoutGen && kgGridVer === kgFilterVer) return true;
  if (kgGridPending) return false;      // 预热中: 走全量批处理, 避免同步重建卡帧
  kgBuildEdgeGrid();
  return true;
}
function kgWarmEdgeGrid() {
  kgGridPending = true;                 // 置位后 ensure 不再同步重建(批处理兜底)
  if (kgGridTick) return;
  kgGridTick = setTimeout(() => {
    kgGridTick = null; kgGridPending = false;
    try {
      if (kgEdgeGrid && kgGridGen === kgLayoutGen && kgGridVer === kgFilterVer) return;  // 已被其他路径建好
      kgBuildEdgeGrid();
    } catch (e) { kgEdgeGrid = null; }
  }, 150);
}
function kgBuildEdgeGrid() {
  const N = kg.nodes.length, E = kg.edges.length, pos = kgPos, edges = kg.edges;
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  for (let i = 0; i < N; i++) { const p = pos[i]; if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0]; if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1]; }
  const spanX = Math.max(1, maxX - minX), spanY = Math.max(1, maxY - minY);
  const cell = Math.max(70, Math.round(spanX / 40), Math.round(spanY / 30));   // ≈40x30 网格
  const cols = Math.max(4, Math.ceil(spanX / cell) + 2), rows = Math.max(4, Math.ceil(spanY / cell) + 2);
  const ox = minX - cell * 0.5, oy = minY - cell * 0.5;
  const cells = new Array(cols * rows).fill(null), evo = [], out = new Float32Array(4);
  const visB = new Int8Array(N);
  for (let i = 0; i < N; i++) visB[i] = kgNodeVisible(i) ? 1 : 0;
  for (let k = 0; k < E; k++) {
    const e = edges[k];
    if (kgFilterRel.has(e.rel)) continue;            // 过滤变化会触发重建
    const i0 = e.source, i1 = e.target;
    if (!visB[i0] || !visB[i1]) continue;
    const ax = pos[i0][0], ay = pos[i0][1], bx = pos[i1][0], by = pos[i1][1];
    if (e.rel === '进化') { evo.push(k); continue; }  // 进化边数量少, 渐变/虚线单独按帧绘制
    let gx0 = Math.floor((Math.min(ax, bx) - ox) / cell), gx1 = Math.floor((Math.max(ax, bx) - ox) / cell);
    let gy0 = Math.floor((Math.min(ay, by) - oy) / cell), gy1 = Math.floor((Math.max(ay, by) - oy) / cell);
    if (gx0 < 0) gx0 = 0; if (gx1 >= cols) gx1 = cols - 1;
    if (gy0 < 0) gy0 = 0; if (gy1 >= rows) gy1 = rows - 1;
    if (gx0 === gx1 && gy0 === gy1) {                 // 短线单格内: 免裁剪直接入格(占多数, 省 Liang-Barsky)
      let m = cells[gy0 * cols + gx0]; if (!m) { m = new Map(); cells[gy0 * cols + gx0] = m; }
      let p = m.get(e.rel); if (!p) { p = new Path2D(); m.set(e.rel, p); }
      p.moveTo(ax, ay); p.lineTo(bx, by);
      continue;
    }
    for (let gy = gy0; gy <= gy1; gy++) {
      const cy0v = oy + gy * cell, cy1v = cy0v + cell;
      for (let gx = gx0; gx <= gx1; gx++) {
        // 线段裁剪到格子内: 每个格子只记录自己那一段, 跨格长边不会重复描边
        if (!kgClipSeg(ax, ay, bx, by, ox + gx * cell, cy0v, ox + (gx + 1) * cell, cy1v, out) || out[0] === out[2]) continue;
        let m = cells[gy * cols + gx]; if (!m) { m = new Map(); cells[gy * cols + gx] = m; }
        let p = m.get(e.rel); if (!p) { p = new Path2D(); m.set(e.rel, p); }
        p.moveTo(out[0], out[1]); p.lineTo(out[2], out[3]);
      }
    }
  }
  kgEdgeGrid = { cells, cols, rows, cell, ox, oy, total: cols * rows };
  kgEvoEdges = evo.length ? new Int32Array(evo) : null;
  kgGridGen = kgLayoutGen; kgGridVer = kgFilterVer;
  return true;
}
// Liang-Barsky 线段裁剪(循环内复用 out 缓冲区, 不产生临时数组)
function kgClipSeg(ax, ay, bx, by, x0, y0, x1, y1, out) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay, px0 = -dx, q0 = ax - x0, q1 = x1 - ax, py0 = -dy, q2 = ay - y0, q3 = y1 - ay;
  for (let i = 0; i < 4; i++) {
    const p = i === 0 ? px0 : i === 1 ? dx : i === 2 ? py0 : dy;
    const q = i === 0 ? q0 : i === 1 ? q1 : i === 2 ? q2 : q3;
    if (p === 0) { if (q < 0) return false; }
    else {
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
      else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
  }
  out[0] = ax + t0 * dx; out[1] = ay + t0 * dy; out[2] = ax + t1 * dx; out[3] = ay + t1 * dy;
  return true;
}
// 边绘制: 网格路径优先(视野占比 <45%), 否则回退全量遍历批处理
function kgDrawEdgesLayer(lctx, edges, vis, col, px, py, focus, fancy, x0m, y0m, x1m, y1m) {
  if (!focus && !kgLofi && kgTryDrawGridEdges(lctx)) {
    kgDrawEvoEdges(lctx, edges, vis, col, px, py, fancy, x0m, y0m, x1m, y1m);
    return;
  }
  // 全量遍历: 普通边按 rel 合并 Path2D 批 stroke; 聚焦/进化渐变边单独绘制
  const batches = new Map();
  for (let k = 0; k < edges.length; k++) {
    const e = edges[k];
    if (kgFilterRel.has(e.rel)) continue;
    const i0 = e.source, i1 = e.target;
    if (!vis[i0] || !vis[i1]) continue;
    let hi = false;
    if (focus) { if (!focus.has(i0) || !focus.has(i1)) continue; hi = true; }
    const ax = px[i0], ay = py[i0], bx = px[i1], by = py[i1];
    if ((ax < x0m && bx < x0m) || (ax > x1m && bx > x1m) || (ay < y0m && by < y0m) || (ay > y1m && by > y1m)) continue;
    const c0 = col[i0], c1 = col[i1];
    if (!kgLofi && (hi || (e.rel === '进化' && fancy))) {
      lctx.lineWidth = (e.rel === '进化') ? (hi ? 2.2 : 1.4) : (hi ? 1.6 : 0.9);
      lctx.globalAlpha = hi ? 0.95 : 0.5;
      const g = lctx.createLinearGradient(ax, ay, bx, by);
      g.addColorStop(0, c0); g.addColorStop(1, c1);
      lctx.strokeStyle = g;
      lctx.setLineDash((!kgLofi && e.rel === '进化' && fancy) ? [5, 4] : []);
      lctx.beginPath(); lctx.moveTo(ax, ay);
      if (!kgLofi && e.rel === '进化' && fancy) {
        const mx = (ax + bx) / 2, my = (ay + by) / 2, dx = bx - ax, dy = by - ay;
        const d = Math.sqrt(dx * dx + dy * dy) || 1, off = Math.min(30, d * 0.16);
        lctx.quadraticCurveTo(mx - dy / d * off, my + dx / d * off, bx, by);
      } else { lctx.lineTo(bx, by); }
      lctx.stroke(); lctx.setLineDash([]); lctx.globalAlpha = 1;
    } else {
      const rel = e.rel;
      let p = batches.get(rel);
      if (!p) { p = new Path2D(); batches.set(rel, p); }
      p.moveTo(ax, ay); p.lineTo(bx, by);
    }
  }
  for (const [rel, p] of batches) {
    if (!p) continue;
    lctx.strokeStyle = KG_REL_COLOR[rel] || 'rgba(150,170,210,.4)';
    lctx.lineWidth = rel === '进化' ? 1.4 : 0.9;
    lctx.globalAlpha = 0.5;
    lctx.stroke(p);
  }
  lctx.globalAlpha = 1;
}
// 网格边: 视口世界矩形 → 可视格子 → 逐 rel stroke 缓存 Path2D(世界坐标, 用 canvas transform 定位)
function kgTryDrawGridEdges(lctx) {
  if (!kgEnsureEdgeGrid()) return false;
  const g = kgEdgeGrid;
  const vx = kgView.x, vy = kgView.y, vk = kgView.k, cx0 = kgCW / 2, cy0 = kgCH / 2, m = 60;
  const wl = (-m - cx0) / vk - vx, wr = (kgCW + m - cx0) / vk - vx;
  const wt = (-m - cy0) / vk - vy, wb = (kgCH + m - cy0) / vk - vy;
  const gx0 = Math.max(0, Math.floor((wl - g.ox) / g.cell)), gx1 = Math.min(g.cols - 1, Math.floor((wr - g.ox) / g.cell));
  const gy0 = Math.max(0, Math.floor((wt - g.oy) / g.cell)), gy1 = Math.min(g.rows - 1, Math.floor((wb - g.oy) / g.cell));
  if (gx1 < gx0 || gy1 < gy0) return true;               // 视口全在图谱外: 无网格边可画
  const cover = (gx1 - gx0 + 1) * (gy1 - gy0 + 1) / g.total;
  if (cover >= 0.45) return false;                       // 视野接近全图: 回退全量(6 次批 stroke 更优)
  const dpr = window.devicePixelRatio || 1;
  lctx.setTransform(vk * dpr, 0, 0, vk * dpr, (vx * vk + cx0) * dpr, (vy * vk + cy0) * dpr);   // 世界→屏幕
  for (let gy = gy0; gy <= gy1; gy++) {
    for (let gx = gx0; gx <= gx1; gx++) {
      const m2 = g.cells[gy * g.cols + gx];
      if (!m2) continue;
      for (const [rel, p] of m2) {
        if (kgFilterRel.has(rel)) continue;
        lctx.strokeStyle = KG_REL_COLOR[rel] || 'rgba(150,170,210,.4)';
        lctx.lineWidth = 0.9 / vk; lctx.globalAlpha = 0.5;   // 世界坐标缩放: 线宽除以 vk 保持屏幕恒定
        lctx.setLineDash([]);
        lctx.stroke(p);
      }
    }
  }
  lctx.setLineDash([]); lctx.globalAlpha = 1;
  lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return true;
}
// 进化边(447条): 逐条绘制, 放大(fancy)时渐变虚线+贝塞尔
function kgDrawEvoEdges(lctx, edges, vis, col, px, py, fancy, x0m, y0m, x1m, y1m) {
  const evo = kgEvoEdges; if (!evo) return;
  if (fancy) {
    for (let e = 0; e < evo.length; e++) {
      const ed = edges[evo[e]];
      const i0 = ed.source, i1 = ed.target;
      if (!vis[i0] || !vis[i1]) continue;
      const ax = px[i0], ay = py[i0], bx = px[i1], by = py[i1];
      if ((ax < x0m && bx < x0m) || (ax > x1m && bx > x1m) || (ay < y0m && by < y0m) || (ay > y1m && by > y1m)) continue;
      const g = lctx.createLinearGradient(ax, ay, bx, by);
      g.addColorStop(0, col[i0]); g.addColorStop(1, col[i1]);
      lctx.strokeStyle = g; lctx.lineWidth = 1.4; lctx.globalAlpha = 0.5;
      lctx.setLineDash([5, 4]); lctx.beginPath(); lctx.moveTo(ax, ay);
      const mx = (ax + bx) / 2, my = (ay + by) / 2, dx = bx - ax, dy = by - ay;
      const d = Math.sqrt(dx * dx + dy * dy) || 1, off = Math.min(30, d * 0.16);
      lctx.quadraticCurveTo(mx - dy / d * off, my + dx / d * off, bx, by);
      lctx.stroke(); lctx.setLineDash([]); lctx.globalAlpha = 1;
    }
  } else {
    let p = null;
    for (let e = 0; e < evo.length; e++) {
      const ed = edges[evo[e]];
      const i0 = ed.source, i1 = ed.target;
      if (!vis[i0] || !vis[i1]) continue;
      const ax = px[i0], ay = py[i0], bx = px[i1], by = py[i1];
      if ((ax < x0m && bx < x0m) || (ax > x1m && bx > x1m) || (ay < y0m && by < y0m) || (ay > y1m && by > y1m)) continue;
      if (!p) p = new Path2D();
      p.moveTo(ax, ay); p.lineTo(bx, by);
    }
    if (p) { lctx.strokeStyle = KG_REL_COLOR['进化']; lctx.lineWidth = 1.4; lctx.globalAlpha = 0.5; lctx.stroke(p); lctx.globalAlpha = 1; }
  }
}
// 动态覆盖层: 选中/悬停环 + 标签 + 力导锚定/拖拽标记(只画少量节点, 挂在静态层之上)
function kgDrawOverlay(ctx) {
  if (!kg || !kgPos.length || kgLofi) return;
  const vx = kgView.x, vy = kgView.y, vk = kgView.k, cx0 = kgCW / 2, cy0 = kgCH / 2;
  const sx = (i) => (kgPos[i][0] + vx) * vk + cx0, sy = (i) => (kgPos[i][1] + vy) * vk + cy0;
  const mark = (i, ringCol) => {
    const x = sx(i), y = sy(i);
    if (x < -40 || x > kgCW + 40 || y < -40 || y > kgCH + 40) return;
    if (!kgNodeVisible(i)) return;
    const n = kg.nodes[i], r = kgNodeR(i);
    ctx.strokeStyle = ringCol; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(x, y, r + 2.4, 0, 6.29); ctx.stroke();
    const isT = kgIsType(n), fs = isT ? 12 : 11;
    ctx.font = (isT ? 'bold ' : '') + fs + 'px "PingFang SC","Microsoft YaHei",sans-serif';
    const w = ctx.measureText(n.name).width;
    ctx.fillStyle = 'rgba(8,12,26,.72)';
    ctx.beginPath(); ctx.roundRect(x - w / 2 - 5, y - r - 22, w + 10, fs + 7, 5); ctx.fill();
    ctx.fillStyle = ringCol === '#fff' ? '#fff' : 'rgba(230,240,252,.92)';
    ctx.textAlign = 'center'; ctx.fillText(n.name, x, y - r - 10 + fs * 0.36); ctx.textAlign = 'left';
  };
  if (kgPick >= 0) mark(kgPick, '#fff');
  if (kgHover >= 0 && kgHover !== kgPick) mark(kgHover, 'rgba(255,255,255,.75)');
  if (kgMode === 'force') {
    for (const i of kgAnchored) {
      if (!kgNodeVisible(i)) continue;
      const x = sx(i), y = sy(i);
      if (x < -40 || x > kgCW + 40 || y < -40 || y > kgCH + 40) continue;
      const r = kgNodeR(i);
      ctx.strokeStyle = 'rgba(251,191,36,.95)'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(x, y, r + 5.2, 0, 6.29); ctx.stroke();
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath(); ctx.arc(x, y - r - 4, 3.6, 0, 6.29); ctx.fill();
      ctx.strokeStyle = '#0b1020'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y - r - 4, 3.6, 0, 6.29); ctx.stroke();
    }
  }
}
function kgImg(i) {
  const p = kg.nodes[i].info && kg.nodes[i].info.image;
  if (!p) return null;
  const src = 'kb/' + String(p).replace(/^kb\//, '');
  let im = kgImgCache[src];
  if (im === undefined) { kgImgCache[src] = null; im = new Image(); im.onload = () => { kgImgVer++; kgReqDraw(); }; im.src = src; kgImgCache[src] = im; }
  return im;
}
// 圆形头像精灵: 裁剪/描边一次, 各缩放级别直接 drawImage(省去每帧 clip)
function kgImgSprite(i) {
  const p = kg.nodes[i].info && kg.nodes[i].info.image;
  if (!p) return null;
  const src = 'kb/' + String(p).replace(/^kb\//, '');
  let cv = kgImgSpr[src];
  if (cv) return cv;
  const im = kgImgCache[src];
  if (!im || !im.complete || !im.naturalWidth) return null;
  cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
  const c = cv.getContext('2d'), R = 29;
  c.save(); c.beginPath(); c.arc(32, 32, R, 0, 6.29); c.clip();
  const s = Math.min(im.naturalWidth, im.naturalHeight), sx = (im.naturalWidth - s) / 2, sy = (im.naturalHeight - s) / 2;
  c.drawImage(im, sx, sy, s, s, 4, 4, 56, 56);
  c.restore();
  c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = 2;
  c.beginPath(); c.arc(32, 32, R, 0, 6.29); c.stroke();
  kgImgSpr[src] = cv;
  return cv;
}
function kgDrawNode(ctx, i, x, y, sel, dim) {
  const n = kg.nodes[i], base = kgNodeColor(n);
  ctx.globalAlpha = dim ? KG_DIM : 1;
  const ring = sel && !kgLofi;
  const r = kgNodeR(i);
  if (kgIsType(n)) {
    // 属性节点: 六边形 + 放射渐变
    const g = ctx.createRadialGradient(x, y, 2, x, y, r + 7);
    g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(0.45, base); g.addColorStop(1, 'rgba(10,16,32,.9)');
    ctx.fillStyle = g;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) { const a = -Math.PI / 2 + k * Math.PI / 3; const px = x + Math.cos(a) * (r + 3), py = y + Math.sin(a) * (r + 3); k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.4; ctx.stroke();
  } else {
    ctx.fillStyle = base;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fill();
    const im = kgImg(i);
    // 放大到一定程度才绘制头像(圆形精灵缓存), 总览时为纯圆点省性能
    if (!kgLofi && kgView.k >= 0.6 && r > 4 && im && im.complete && im.naturalWidth > 0) {
      const spr = kgImgSprite(i);
      if (spr) { ctx.drawImage(spr, x - r, y - r, r * 2, r * 2); }
      else {
        ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.clip();
        ctx.drawImage(im, x - r, y - r, r * 2, r * 2); ctx.restore();
      }
    } else if (r > 4) {
      ctx.fillStyle = 'rgba(255,255,255,.32)';
      ctx.beginPath(); ctx.arc(x - r * 0.28, y - r * 0.35, r * 0.5, 0, 6.29); ctx.fill();
    }
    ctx.lineWidth = 1; ctx.strokeStyle = ring ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.25)'; ctx.stroke();
  }
  if (ring) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.arc(x, y, r + 2.4, 0, 6.29); ctx.stroke(); }
  // 力导锚定标记: 金色环 + 锚点
  if (kgMode === 'force' && kgAnchored.has(i)) {
    ctx.strokeStyle = 'rgba(251,191,36,.95)'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(x, y, r + 5.2, 0, 6.29); ctx.stroke();
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.arc(x, y - r - 4, 3.6, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#0b1020'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y - r - 4, 3.6, 0, 6.29); ctx.stroke();
  }
  // 标签: 选中/悬停 / 放大到一定程度 / 属性节点始终
  const isT = kgIsType(n);
  if (!kgLofi && (sel || (kgView.k > 1.5 && r > 4) || (isT && kgView.k > 0.7))) {
    const fs = isT ? 12 : 11;
    ctx.font = (isT ? 'bold ' : '') + fs + 'px "PingFang SC","Microsoft YaHei",sans-serif';
    const w = ctx.measureText(n.name).width;
    ctx.fillStyle = 'rgba(8,12,26,.72)';
    ctx.beginPath(); ctx.roundRect(x - w / 2 - 5, y - r - 22, w + 10, fs + 7, 5); ctx.fill();
    ctx.fillStyle = ring ? '#fff' : 'rgba(230,240,252,.92)';
    ctx.textAlign = 'center'; ctx.fillText(n.name, x, y - r - 10 + fs * 0.36); ctx.textAlign = 'left';
  }
  ctx.globalAlpha = 1;
}
// ---- 力导视图: Web Worker 后台计算(斥力空间网格加速 + 边弹簧 + 中心引力) ----
const kgForceSrc = 'onmessage=function(ev){var N=ev.data.N,edges=ev.data.edges,W=ev.data.W,H=ev.data.H;var anch=ev.data.anch||null;var pos=new Float32Array(ev.data.init);var iters=90,d0=110,rep=52000,grav=0.010,vel=new Float32Array(N*2);var cutoff=Math.max(220,d0*2.4),cell=Math.max(110,cutoff*0.6);var R0=(W<H?W:H)*0.42,COLS=Math.max(4,Math.ceil(R0*2/cell)+2),ROWS=COLS;var cellHead=new Int32Array(COLS*ROWS),cellNext=new Int32Array(N);for(var it=0;it<iters;it++){for(var k=0;k<edges.length;k++){var i0=edges[k*2],i1=edges[k*2+1];var ax=pos[i0*2],ay=pos[i0*2+1],bx=pos[i1*2],by=pos[i1*2+1];var dx=bx-ax,dy=by-ay,d=Math.sqrt(dx*dx+dy*dy)||1,f=(d-d0)*0.02;if(!anch||!anch[i0]){pos[i0*2]+=dx/d*f;pos[i0*2+1]+=dy/d*f;}if(!anch||!anch[i1]){pos[i1*2]-=dx/d*f;pos[i1*2+1]-=dy/d*f;}}cellHead.fill(-1);for(var i=0;i<N;i++){var cx=Math.max(1,Math.min(COLS-2,((pos[i*2]+R0)/cell)|0));var cy=Math.max(1,Math.min(ROWS-2,((pos[i*2+1]+R0)/cell)|0));var ck=cx+cy*COLS;cellNext[i]=cellHead[ck];cellHead[ck]=i;}for(var i=0;i<N;i++){if(anch&&anch[i])continue;var xi=pos[i*2],yi=pos[i*2+1];var cx=Math.max(1,Math.min(COLS-2,((xi+R0)/cell)|0));var cy=Math.max(1,Math.min(ROWS-2,((yi+R0)/cell)|0));var fx=0,fy=0;for(var ox=-1;ox<=1;ox++)for(var oy=-1;oy<=1;oy++){for(var j=cellHead[(cx+ox)+(cy+oy)*COLS];j>=0;j=cellNext[j]){if(j===i)continue;var dx=xi-pos[j*2],dy=yi-pos[j*2+1],d2=dx*dx+dy*dy;if(d2>cutoff*cutoff)continue;var dd=Math.sqrt(d2)||1,ff=Math.min(rep/d2,160);fx+=dx/dd*ff;fy+=dy/dd*ff;}}vel[i*2]+=fx;vel[i*2+1]+=fy;vel[i*2]=vel[i*2]*0.55-xi*grav;vel[i*2+1]=vel[i*2+1]*0.55-yi*grav;pos[i*2]+=vel[i*2];pos[i*2+1]+=vel[i*2+1];}}postMessage(pos.buffer,[pos.buffer]);};';
function kgBuildForce() {
  const N = kg.nodes.length;
  if (!kgForceWorker) {
    try { kgForceWorker = new Worker(URL.createObjectURL(new Blob([kgForceSrc], { type: 'text/javascript' }))); }
    catch (e) { kgForceWorker = null; }
  }
  const stat = $('#kgStat');
  if (!kgForceWorker) { if (stat) stat.textContent = '此浏览器不支持 Web Worker, 力导布局不可用'; kgTouched = true; kgFitAll(); kbRedraw(); return; }
  const anchPos = new Map();
  kgAnchored.forEach(i => { if (i < N) anchPos.set(i, kgPos[i].slice()); });
  kgPos = kg.nodes.map(() => [0, 0]); kgAssignHome(); kgOrder = null; kgClustCache = null;
  kgLayoutGen++;
  kgWarmEdgeGrid();
  anchPos.forEach((v, i) => { kgPos[i] = [v[0], v[1]]; });
  const init = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) { init[i * 2] = kgPos[i][0]; init[i * 2 + 1] = kgPos[i][1]; }
  const req = ++kgForceReq;
  const oldTxt = stat ? stat.textContent : '';
  if (stat) stat.textContent = '力导布局计算中…';
  kgForceWorker.onmessage = ev => {
    if (req !== kgForceReq) return;   // 已切换视图, 丢弃过期结果
    const arr = new Float32Array(ev.data);
    for (let i = 0; i < N; i++) kgPos[i] = [arr[i * 2], arr[i * 2 + 1]];
    anchPos.forEach((v, i) => { kgPos[i] = [v[0], v[1]]; });
    kgLayoutGen++;
    kgWarmEdgeGrid();
    kgHome = kgPos.map(p => [p[0], p[1]]);
    kgView = { x: 0, y: 0, k: 1 }; kgOrder = null; kgClustCache = null;
    if (stat) stat.textContent = oldTxt;
    kgFitAll(); kgTouched = true; kbRedraw();
  };
  const eb = new Int32Array(kg.edges.length * 2);
  for (let i = 0; i < kg.edges.length; i++) { eb[i * 2] = kg.edges[i].source; eb[i * 2 + 1] = kg.edges[i].target; }
  const anch = new Int32Array(N);
  kgAnchored.forEach(i => { if (i < N) anch[i] = 1; });
  const msg = { N: N, edges: eb, W: kgCW, H: kgCH, init: init.buffer, anch: anch };
  try { kgForceWorker.postMessage(msg, [eb.buffer, init.buffer]); }
  catch (e) { kgForceWorker.postMessage({ N: N, edges: eb, W: kgCW, H: kgCH, init: init.buffer, anch: anch }); }
}
// ---- 3D 球面视图 ----
function kgBuild3D() {
  const shells = { type: 1.0, pokemon: 2.2, place: 2.2, move: 3.4, ability: 3.4, item: 3.4 };
  kgP3 = kg.nodes.map(n => {
    const cat = n.cat, R = shells[cat] || 2.6;
    const u = Math.random(), v = Math.random();
    const th = 2 * Math.PI * u, ph = Math.acos(2 * v - 1);
    return [Math.sin(ph) * Math.cos(th) * R * 170, Math.sin(ph) * Math.sin(th) * R * 170, Math.cos(ph) * R * 170];
  });
  kgCam = { rx: -0.55, ry: 0.45, dist: 1150 };
  kgD3Ord = null; kgD3OrdFp = '';
}
function kgProject3D() {
  const cx = Math.cos(kgCam.rx), sx = Math.sin(kgCam.rx), cy = Math.cos(kgCam.ry), sy = Math.sin(kgCam.ry);
  const out = new Array(kg.nodes.length);
  for (let i = 0; i < kg.nodes.length; i++) {
    const p = kgP3[i];
    let x = p[0] * cy + p[2] * sy, y = p[1], z = -p[0] * sy + p[2] * cy;
    const y2 = y * cx - z * sx, z2 = y * sx + z * cx;
    out[i] = [x, y2, z2];
  }
  return out;
}
function kgDraw3D(ctx) {
  const grd = ctx.createRadialGradient(kgCW / 2, kgCH * 0.4, 0, kgCW / 2, kgCH * 0.4, Math.max(kgCW, kgCH) * 0.9);
  grd.addColorStop(0, '#131c3a'); grd.addColorStop(1, '#0b1020');
  ctx.fillStyle = grd; ctx.fillRect(0, 0, kgCW, kgCH);
  kgDrawStars(ctx);
  const cam = kgProject3D(), focus = (kgPick >= 0) ? kgPick : kgHover;
  const persp = () => kgCam.dist;
  const S = p => { const zz = p[2] + persp(), pF = persp() * 1.6 / zz; return [p[0] * pF + kgCW / 2, p[1] * pF + kgCH / 2, p[2], pF]; };
  const sc = cam.map(S);
  // 边(只画焦点邻域, 否则太密)
  if (focus >= 0) {
    ctx.lineCap = 'round';
    for (const [e, rel] of kg.adj[focus]) {
      if (kgFilterRel.has(rel)) continue;
      if (!kgNodeVisible(e)) continue;
      const a = sc[focus], b = sc[e]; if (!a || !b) continue;
      ctx.strokeStyle = KG_REL_COLOR[rel] || 'rgba(140,170,220,.5)';
      ctx.globalAlpha = 0.85; ctx.lineWidth = rel === '进化' ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  // 节点按深度排序绘制（相机 rx/ry 不变时复用上次排序，省去每帧 O(NlogN)）
  const d3Fp = kgCam.rx.toFixed(5) + '|' + kgCam.ry.toFixed(5);
  if (kgD3OrdFp !== d3Fp) { kgD3Ord = Array.from({ length: kg.nodes.length }, (_, i) => i).sort((i, j) => sc[j][2] - sc[i][2]); kgD3OrdFp = d3Fp; }
  for (const i of kgD3Ord) {
    if (!kgNodeVisible(i)) continue;
    const p = sc[i], x = p[0], y = p[1], s = p[3];
    if (x < -30 || x > kgCW + 30 || y < -30 || y > kgCH + 30) continue;
    const n = kg.nodes[i], r = Math.max(1.6, kgNodeR(i) * Math.min(2.6, s / 30));
    const sel = (i === kgPick || i === kgHover), base = kgNodeColor(n);
    ctx.globalAlpha = sel ? 1 : Math.max(0.18, Math.min(0.9, 1.1 - p[2] / 1400));
    ctx.fillStyle = base;
    ctx.shadowColor = base; ctx.shadowBlur = sel ? 18 : 6;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fill(); ctx.shadowBlur = 0;
    if (sel || (kgView.k > 1 && r > 3)) {
      ctx.font = '11px "PingFang SC","Microsoft YaHei",sans-serif';
      const w = ctx.measureText(n.name).width;
      ctx.fillStyle = 'rgba(8,12,26,.72)'; ctx.beginPath(); ctx.roundRect(x - w / 2 - 5, y - r - 20, w + 10, 18, 5); ctx.fill();
      ctx.fillStyle = 'rgba(230,240,252,.95)'; ctx.textAlign = 'center'; ctx.fillText(n.name, x, y - r - 6); ctx.textAlign = 'left';
    }
  }
  ctx.globalAlpha = 1;
}
function kgFindNode3D(x, y) {
  const cam = kgProject3D(), persp = () => kgCam.dist;
  const pF = persp() * 1.6;
  let best = -1, bd = 14 * 14;
  for (let i = 0; i < kg.nodes.length; i++) {
    if (!kgNodeVisible(i)) continue;
    const z = cam[i][2] + persp(), s = pF / z;
    const px = cam[i][0] * s + kgCW / 2, py = cam[i][1] * s + kgCH / 2;
    const dx = px - x, dy = py - y, d2 = dx * dx + dy * dy;
    if (d2 < bd) { bd = d2; best = i; }
  }
  return best;
}
// ---- 视图切换: 分区 / 聚焦子图 / 力导 / 3D ----
function kgSetView(v) {
  if (!kg) return;
  kgMode = v;
  const set = (id, on) => { const b = $(id); if (b) b.classList.toggle('on', on); };
  set('#kgVPart', v === 'part'); set('#kgVSub', v === 'sub'); set('#kgVForce', v === 'force'); set('#kgV3d', v === '3d');
  const g = $('#kgSubDgrp'); if (g) g.style.display = v === 'sub' ? 'flex' : 'none';
  const dc = $('#kgDegCut'); if (dc) dc.disabled = v === '3d';
  const lb = $('#kgLayoutBtn'); if (lb) lb.disabled = v === '3d';
  kgHover = -1; kgLofi = false; if (kgLoT) clearTimeout(kgLoT);
  if (v === 'sub') { if (kgPick < 0) kgPick = 0; kgBuildSub(); kgTouched = true; kbRedraw(); return; }
  if (v === '3d') { kgBuild3D(); if (kgPick < 0) kgPick = kg.nodes.findIndex(n => n.cat === 'pokemon'); kgView = { x: 0, y: 0, k: 1 }; kbRedraw(); return; }
  if (v === 'force') { kgBuildForce(); return; }
  // part
  kgInitLayout(); kgTouched = false; kgFitAll(); kbRedraw();
}
// ---- 度数裁剪滑条 ----
function kgUpdateDegSlider() {
  const el = $('#kgDegCut'); if (!el) return;
  let mx = 1;
  kg.deg.forEach(d => { if (d > mx) mx = d; });
  el.max = Math.max(1, mx);
}
function kgDegInput() {
  const el = $('#kgDegCut'), val = $('#kgDegVal');
  if (!el) return;
  kgDegCut = +el.value;
  if (val) val.textContent = kgDegCut;
  kgFilterVer++; kgClustCache = null; kgWarmEdgeGrid();   // 可见集变化 -> 聚合簇/边网格失效
  kbRedraw();
}
// ---- 分类筛选 + 连线关系筛选(图例同步) ----
function kgLegendSync() {
  const box = $('#kbRelLg'); if (!box) return;
  box.innerHTML = '';
  for (const r of Object.keys(kgRelCount)) {
    const off = kgFilterRel.has(r);
    const row = document.createElement('div');
    row.className = 'kb-lrow';
    row.style.opacity = off ? 0.25 : 1;
    row.innerHTML = '<span class="edge" style="background:' + (KG_REL_COLOR[r] || 'rgba(150,170,210,.55)') + '"></span>' + esc(r) + '<span style="margin-left:auto;color:#6f7f9e">' + kgRelCount[r] + '</span>';
    box.appendChild(row);
  }
}
function kgBuildFilters() {
  const bar = $('#kbFilters'); if (!bar) return;
  bar.innerHTML = '';
  // 连线类型过滤
  const cap1 = document.createElement('div'); cap1.className = 'cap'; cap1.textContent = '~ 连线'; bar.appendChild(cap1);
  const relBox = document.createElement('div'); relBox.className = 'relg'; bar.appendChild(relBox);
  for (const r of Object.keys(kgRelCount)) {
    const b = document.createElement('span'); b.className = 'fc';
    b.classList.toggle('off', kgFilterRel.has(r));
    b.innerHTML = '<b style="color:' + (KG_REL_COLOR[r] || '#9fb0ca') + '">' + esc(r) + '</b> ' + kgRelCount[r];
    b.onclick = () => {
      kgFilterRel.has(r) ? kgFilterRel.delete(r) : kgFilterRel.add(r);
      b.classList.toggle('off', kgFilterRel.has(r));
      kgFilterVer++; kgClustCache = null; kgWarmEdgeGrid();
      kgLegendSync(); kbRedraw();
    };
    relBox.appendChild(b);
  }
  // 节点分类过滤
  const cap2 = document.createElement('div'); cap2.className = 'cap'; cap2.textContent = '● 节点'; bar.appendChild(cap2);
  for (const c of Object.keys(kgCatCount)) {
    const b = document.createElement('span'); b.className = 'fc';
    b.classList.toggle('off', kgFilterNode.has(c));
    b.innerHTML = '<b>' + esc(KG_CAT_CN[c] || c) + '</b> ' + kgCatCount[c];
    b.onclick = () => {
      kgFilterNode.has(c) ? kgFilterNode.delete(c) : kgFilterNode.add(c);
      b.classList.toggle('off', kgFilterNode.has(c));
      kgFilterVer++; kgClustCache = null;
      kbRedraw();
    };
    bar.appendChild(b);
  }
  kgLegendSync();
  const lg = $('#kbLegend'); if (lg) lg.style.display = 'block';
}
function kbGraphHitXY(x, y) {
  if (!kg) return -1;
  let best = -1, bd = 81;
  for (let i = 0; i < kg.nodes.length; i++) {
    if (!kgNodeVisible(i)) continue;
    const dx = sxP(kgPos[i]) - x, dy = syP(kgPos[i]) - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bd) { bd = d2; best = i; }
  }
  return best;
}
function kbGraphDown(ev) {
  kgDown = { x: ev.clientX, y: ev.clientY }; kgMoved = 0; kgDragNode = -1;
  if (!kg) return;
  if (kgMode === 'force') {
    const cv = $('#kbGraphCanvas'); const rect = cv.getBoundingClientRect();
    kgDragNode = kbGraphHitXY(ev.clientX - rect.left, ev.clientY - rect.top);
  }
}
function kbGraphMove(ev) {
  if (!kgDown || !kg) return;
  const dx = ev.clientX - kgDown.x, dy = ev.clientY - kgDown.y;
  if (kgMode === '3d') {                    // 3D: 拖拽旋转相机
    if (!dx && !dy) return;
    kgMoved = 1; kgTouched = true;
    kgCam.ry += dx * 0.005; kgCam.rx = Math.max(-1.5, Math.min(1.5, kgCam.rx + dy * 0.005));
    kgDown = { x: ev.clientX, y: ev.clientY };
    kgLofiOn(); kgReqDraw();
    return;
  }
  if (kgMode === 'force' && kgDragNode >= 0) {   // 力导: 拖拽单个节点（走 lofi + rAF 节流，避免全量重绘卡顿）
    kgMoved = 1; kgTouched = true;
    const cv = $('#kbGraphCanvas'); const rect = cv.getBoundingClientRect();
    kgPos[kgDragNode] = [(ev.clientX - rect.left - kgCW / 2) / kgView.k - kgView.x, (ev.clientY - rect.top - kgCH / 2) / kgView.k - kgView.y];
    kgLayoutGen++;   // 拖动改变位置 → 静态层/网格失效
    kgLofiOn(); kgReqDraw();
    return;
  }
  if (Math.abs(dx) + Math.abs(dy) <= 3) return;
  kgMoved = 1; kgLofiOn(); kgTouched = true;
  kgView.x += dx / kgView.k;   // 拖拽平移整个画布(视口), 不移动节点
  kgView.y += dy / kgView.k;
  kgDown = { x: ev.clientX, y: ev.clientY };
  kgReqDraw();
}
function kbGraphUp(ev) {
  if (!kgDown || !kg) return;
  const wasMoved = kgMoved;
  kgDown = null; kgMoved = 0;
  const cv = $('#kbGraphCanvas'); const rect = cv.getBoundingClientRect();
  const lx = ev.clientX - rect.left, ly = ev.clientY - rect.top;
  if (kgMode === 'force' && kgDragNode >= 0) {
    kgLofiOff();   // 拖拽过程中开启了 lofi 节流，松手后恢复高清
    // 拖放完成: 移动过则锚定; 原地点击锚定节点则解锁, 否则打开详情/文档
    if (!wasMoved && kgAnchored.has(kgDragNode)) { kgAnchored.delete(kgDragNode); kgDragNode = -1; kbRedraw(); return; }
    if (!wasMoved) { const d = kgDragNode; kgDragNode = -1; kgPick = d; kbOpenNode(d); kbRedraw(); return; }
    kgAnchored.add(kgDragNode); kgDragNode = -1;
    kbRedraw();
    return;
  }
  kgLofiOff();
  if (wasMoved) return;
  const hit = kgMode === '3d' ? kgFindNode3D(lx, ly) : kbGraphHitXY(lx, ly);
  if (hit >= 0) { kgPick = hit; kbOpenNode(hit); }
  else kbGdHide();
  kbRedraw();
}
// 点击节点直接打开：属性→抽屉类型视图；本地文档→图谱内抽屉查看文档；外链→系统浏览器；其余→详情抽屉
function kbOpenNode(i) {
  if (!kg || i < 0) return;
  const n = kg.nodes[i];
  if (n.cat === 'type') { kbShowNodeInfo(i); return; }
  if (n.url && /^https?:\/\//.test(n.url)) {
    if (window.kbAPI && window.kbAPI.openExternal) window.kbAPI.openExternal(n.url);
    return;
  }
  if (n.id) {
    kbShowNodeDoc(i);   // 图谱内查看文档（节点 id 即完整文档 uid "cat::名字"），不跳离图谱页
    return;
  }
  kbShowNodeInfo(i);
}
function kbGraphWheel(ev) {
  ev.preventDefault();
  const cv = $('#kbGraphCanvas');
  const rect = cv.getBoundingClientRect();
  const mx = ev.clientX - rect.left, my = ev.clientY - rect.top;
  if (kgMode === '3d') {                    // 3D: 滚轮缩放相机距离
    kgCam.dist = Math.max(420, Math.min(4200, kgCam.dist * (ev.deltaY < 0 ? 0.92 : 1.08)));
    kbRedraw();
    return;
  }
  kgLofiOn(); kgTouched = true;
  const f = ev.deltaY < 0 ? 1.12 : 0.89;
  const wx = (mx - kgCW / 2) / kgView.k - kgView.x, wy = (my - kgCH / 2) / kgView.k - kgView.y;
  kgView.k = Math.max(0.05, Math.min(3, kgView.k * f));
  kgView.x = (mx - kgCW / 2) / kgView.k - wx;
  kgView.y = (my - kgCH / 2) / kgView.k - wy;
  kgReqDraw();
  if (kgLoT) clearTimeout(kgLoT);
  kgLoT = setTimeout(() => { kgLofi = false; kbRedraw(); }, 160);
}
function kbGraphDbl(ev) {
  const cv = $('#kbGraphCanvas');
  const rect = cv.getBoundingClientRect();
  const hit = kgMode === '3d' ? kgFindNode3D(ev.clientX - rect.left, ev.clientY - rect.top) : kbGraphHitXY(ev.clientX - rect.left, ev.clientY - rect.top);
  if (hit < 0) return;
  kgFocusNode(hit);
}
function kgFocusNode(i) {
  kgPick = i; kgTouched = true;
  if (kgMode === 'sub') kgBuildSub();
  else { kgView.k = Math.min(2.5, Math.max(kgView.k, 1.3)); kgView.x = -kgPos[i][0]; kgView.y = -kgPos[i][1]; }
  kbRedraw();
  kbShowNodeInfo(i);
}
async function kbShowNodeInfo(i) {
  const box = kbGdShow();
  if (!box || !kg) return;
  const n = kg.nodes[i];
  if (n.cat === 'type') {
    let t;
    try { t = await window.kbAPI.typeView(n.name); } catch (err) { t = null; }
    if (!t || !t.rows) { box.innerHTML = '<button class="kb-gd-close" title="关闭">×</button><div class="kb-gd-title">' + esc(n.name) + '</div><p>无法加载该属性。</p>'; const c1 = box.querySelector('.kb-gd-close'); if (c1) c1.onclick = kbGdHide; return; }
    let html = '<button class="kb-gd-close" title="关闭">×</button><div class="kb-gd-title">' + esc(n.name) + '系宝可梦 <b>' + t.rows.length + '</b> 只</div><div class="kb-type-grid">';
    html += t.rows.map((r) => '<button class="kb-type-item" data-uid="' + esc(r.uid) + '"><img src="kb/img/' + esc(r.img) + '" alt="' + esc(r.title) + '" loading="lazy" onerror="this.style.display=\'none\'"><span>' + esc(r.title) + '</span><em>#' + esc(r.ndex) + '</em></button>').join('');
    html += '</div>';
    box.innerHTML = html;
    const c2 = box.querySelector('.kb-gd-close');
    if (c2) c2.onclick = kbGdHide;
    box.querySelectorAll('.kb-type-item').forEach((el) => {
      el.onclick = () => {
        const idx = kbNodeIndexByUid(el.dataset.uid);
        if (idx >= 0 && kg) kbShowNodeDoc(idx);   // 图谱内查看，不跳离图谱页
        else openKbDoc(el.dataset.uid);
      };
    });
    return;
  }
  const info = n.info || {};
  let html = '<button class="kb-gd-close" title="关闭">×</button>';
  if (info.image) html += '<img class="kb-gd-img" src="kb/' + esc(String(info.image).replace(/^kb\//, '')) + '" alt="" onerror="this.style.display=\'none\'">';
  html += '<div class="kb-gd-title">' + esc(n.name) + '<span class="kb-gd-rel">' + esc(KG_CAT_CN[n.cat] || n.cat || '') + '</span></div>';
  const typeVal = info['类型'] || info['属性'] || info['树果属性'];
  if (typeVal) {
    const arr = Array.isArray(typeVal) ? typeVal : [typeVal];
    html += '<div class="kb-gd-tyrow">' + arr.map(t => '<span class="kb-gd-tychip" style="background:' + (KG_TYPE_COLOR[t] || '#3a4866') + '">' + esc(t) + '</span>').join('') + '</div>';
  }
  if (info['总种族值'] != null && info['总种族值'] !== '') {
    const v = Math.max(0, Math.min(720, +info['总种族值'] || 0));
    html += '<div class="kb-gd-bst"><span class="kb-gd-bstl">种族值</span><div class="kb-gd-bstr"><div class="kb-gd-bstf" style="width:' + (v * 100 / 720) + '%"></div></div><b>' + v + '</b></div>';
  }
  for (const k in info) {
    if (k === 'image' || k === '类型' || k === '属性' || k === '树果属性' || k === '总种族值') continue;
    const v = info[k]; if (v == null || v === '') continue;
    html += '<div class="kb-gd-kv"><b>' + esc(k) + '</b><span>' + esc(Array.isArray(v) ? v.join('、') : v) + '</span></div>';
  }
  // 关联邻居列表(点击跳转)
  const seen = new Set();
  const nbs = [];
  for (const [e, rel] of kg.adj[i]) {
    if (seen.has(e)) continue; seen.add(e);
    nbs.push({ idx: e, node: kg.nodes[e], rel });
  }
  if (nbs.length) {
    html += '<div class="kb-gd-nei"><b>关联 · ' + nbs.length + '</b><div class="kb-gd-neilist">' + nbs.map(({ idx, node, rel }) =>
      '<a class="kb-gd-nb" data-i="' + idx + '"><span>' + esc(node.name) + '</span><em>' + esc(KG_CAT_CN[node.cat] || node.cat || '') + (rel ? ' · ' + esc(rel) : '') + '</em></a>'
    ).join('') + '</div></div>';
  }
  const acts = [];
  if (n.id && n.cat !== 'type') acts.push('<button id="kbGdDocBtn" class="admin-btn primary">查看文档</button>');
  if (n.url && /^https?:\/\//.test(n.url)) acts.push('<button id="kbGdExtBtn" class="admin-btn">打开外链</button>');
  if (acts.length) html += '<div class="kb-gd-actions">' + acts.join('') + '</div>';
  box.innerHTML = html;
  const c = box.querySelector('.kb-gd-close');
  if (c) c.onclick = kbGdHide;
  box.querySelectorAll('.kb-gd-nb').forEach((a) => { a.onclick = () => kgFocusNode(+a.dataset.i); });
  const btn = $('#kbGdDocBtn');
  if (btn) btn.onclick = () => kbShowNodeDoc(i);   // 图谱内查看文档，不跳离图谱页
  const ebtn = $('#kbGdExtBtn');
  if (ebtn) ebtn.onclick = () => { if (window.kbAPI && window.kbAPI.openExternal) window.kbAPI.openExternal(n.url); };
}

// ---- 知识图谱治理（孤立点关联 / 合并节点 / 手工增删边）----
const kgGovPick = { iso: -1, tgt: -1, keep: -1, drop: -1, ea: -1, eb: -1 };
let kgGovDirty = false;

function kgGovMsg(text, isErr) {
  const m = $('#kgGovMsg');
  if (!m) return;
  m.textContent = text || '';
  m.classList.toggle('err', !!isErr);
}
// 按名称/id 搜索节点；pool='iso' 只搜孤立节点（deg=0）
function kgGovSearch(term, maxN, pool) {
  const t = String(term || '').trim().toLowerCase();
  const res = [];
  if (!kg) return res;
  for (let i = 0; i < kg.nodes.length && res.length < (maxN || 8); i++) {
    if (pool === 'iso' && kg.deg[i] > 0) continue;
    const n = kg.nodes[i];
    if ((n.name || '').toLowerCase().includes(t) || (n.id || '').toLowerCase().includes(t)) res.push({ i, n });
  }
  return res;
}
function kgGovRenderMatches(box, list) {
  if (!box) return;
  box.innerHTML = '';
  list.forEach(({ i, n }) => {
    const b = document.createElement('button');
    b.className = 'kg-gov-m';
    b.innerHTML = esc(n.name) + ' <em>' + esc(KG_CAT_CN[n.cat] || n.cat || '') + '</em>';
    b.dataset.i = i;
    box.appendChild(b);
  });
}
// 为治理面板的节点选择输入框绑定「输入即搜 + 点击选定」
function kgGovBindPick(inputId, matchId, key, pool) {
  const input = $(inputId), match = $(matchId);
  if (!input || !match) return;
  input.addEventListener('input', () => kgGovRenderMatches(match, kgGovSearch(input.value, 8, pool)));
  match.addEventListener('click', (e) => {
    const b = e.target.closest('.kg-gov-m');
    if (!b || !kg) return;
    const i = +b.dataset.i;
    if (!kg.nodes[i]) return;
    kgGovPick[key] = i;
    input.value = kg.nodes[i].name;
    match.innerHTML = '';
    kgGovRefreshBtnState();
  });
}
function kgGovRefreshBtnState() {
  const linkBtn = $('#kgGovIsoLink');
  if (linkBtn) {
    const ok = kgGovPick.iso >= 0 && kgGovPick.tgt >= 0 && kgGovPick.iso !== kgGovPick.tgt;
    linkBtn.disabled = !ok;
    linkBtn.textContent = ok ? '关联 → ' + kg.nodes[kgGovPick.tgt].name : '请选择孤立节点与目标节点';
  }
  const mergeBtn = $('#kgGovMergeBtn');
  if (mergeBtn) mergeBtn.disabled = !(kgGovPick.keep >= 0 && kgGovPick.drop >= 0 && kgGovPick.keep !== kgGovPick.drop);
  const addBtn = $('#kgGovAddEdge');
  if (addBtn) addBtn.disabled = !(kgGovPick.ea >= 0 && kgGovPick.eb >= 0 && kgGovPick.ea !== kgGovPick.eb);
}
function kgGovRenderIsoList() {
  const box = $('#kgGovIsoList');
  if (!box || !kg) return;
  const f = String(($('#kgGovIsoIn').value) || '').trim().toLowerCase();
  const iso = [];
  for (let i = 0; i < kg.nodes.length; i++) if (!kg.deg[i]) iso.push(i);
  const cnt = $('#kgGovIsoCount');
  if (cnt) cnt.textContent = iso.length;
  const list = iso.filter((i) => !f || (kg.nodes[i].name || '').toLowerCase().includes(f));
  box.innerHTML = list.length
    ? list.map((i) => '<div class="kg-gov-iso' + (kgGovPick.iso === i ? ' on' : '') + '" data-i="' + i + '"><span>' + esc(kg.nodes[i].name) + '</span><em>' + esc(KG_CAT_CN[kg.nodes[i].cat] || kg.nodes[i].cat || '') + '</em></div>').join('')
    : '<p class="kg-gov-tip">' + (f ? '没有匹配的孤立节点' : '当前没有孤立节点，很干净。') + '</p>';
}
function kgGovRenderEdges() {
  const box = $('#kgGovEdgeList');
  if (!box || !kg) return;
  const f = String(($('#kgGovEdgeF').value) || '').trim().toLowerCase();
  const rows = [];
  for (let i = 0; i < kg.edges.length && rows.length < 200; i++) {
    const e = kg.edges[i];
    const na = kg.nodes[e.source], nb = kg.nodes[e.target];
    if (!na || !nb) continue;
    if (f && !((na.name || '').toLowerCase().includes(f) || (nb.name || '').toLowerCase().includes(f))) continue;
    rows.push({ i, e, na, nb });
  }
  box.innerHTML = rows.length
    ? rows.map((r) => '<div class="kg-gov-edge" data-ei="' + r.i + '"><span>' + esc(r.na.name) + ' —' + esc(r.e.rel) + '→ ' + esc(r.nb.name) + '</span><button title="删除该边">删除</button></div>').join('')
    : '<p class="kg-gov-tip">' + (f ? '没有匹配的边' : '暂无边') + '</p>';
  box.querySelectorAll('.kg-gov-edge').forEach((el) => {
    const btn = el.querySelector('button');
    if (btn) btn.onclick = () => kgGovDelEdge(+el.dataset.ei);
  });
}
function kgGovRefresh() {
  if (!kg) return;
  kgGovRenderIsoList();
  kgGovRenderEdges();
  kgGovRefreshBtnState();
  const st = $('#kgStat');
  if (st) st.textContent = kg.nodes.length + ' 节点 · ' + kg.edges.length + ' 边';
}
function kgGovToggle() {
  const p = $('#kgGovPanel');
  if (!p) return;
  const open = p.classList.contains('hidden');
  p.classList.toggle('hidden', !open);
  if (open) { kgGovMsg(''); kgGovRefresh(); }
}
function kgGovClose() {
  const p = $('#kgGovPanel');
  if (p) p.classList.add('hidden');
}
function kgGovSwitchTab(t) {
  document.querySelectorAll('.kg-gov-tab').forEach((b) => b.classList.toggle('on', b.dataset.gov === t));
  $('#kgGovIso').classList.toggle('hidden', t !== 'iso');
  $('#kgGovMerge').classList.toggle('hidden', t !== 'merge');
  $('#kgGovEdge').classList.toggle('hidden', t !== 'edge');
  if (t === 'edge') kgGovRenderEdges();
}
// 编辑后重建图谱（邻接/统计/布局/筛选栏），视图回退到分区（力导/3D 计算成本高且数据已变）
function kgGovRebuild(preferSub) {
  if (!kg) return;
  kbGraphData = { nodes: kg.nodes, edges: kg.edges, stats: { nodes: kg.nodes.length, edges: kg.edges.length } };
  kg = null;
  kgSetup();
  kgSetView(preferSub && kgMode === 'part' && kgPick >= 0 ? 'sub' : 'part');
  kgGovRefresh();
}
function kgGovLinkIso() {
  const a = kgGovPick.iso, b = kgGovPick.tgt;
  if (!kg || a < 0 || b < 0 || a === b) return;
  const rel = $('#kgGovIsoRel').value || '相关';
  kg.edges.push({ source: a, target: b, rel });
  kgGovDirty = true;
  kgGovMsg('已关联：' + kg.nodes[a].name + ' ——' + rel + '→ ' + kg.nodes[b].name);
  kgGovRebuild(false);
  kgGovPick.iso = -1; kgGovPick.tgt = -1;
  $('#kgGovIsoIn').value = ''; $('#kgGovTgtIn').value = ''; $('#kgGovIsoMatch').innerHTML = ''; $('#kgGovTgtMatch').innerHTML = '';
  kgGovRefresh();
}
function kgGovMerge() {
  const keep = kgGovPick.keep, drop = kgGovPick.drop;
  if (!kg || keep < 0 || drop < 0 || keep === drop) return;
  const keepName = kg.nodes[keep].name, dropName = kg.nodes[drop].name;
  if (!confirm('确定把「' + dropName + '」合并进「' + keepName + '」？\n' + dropName + ' 的全部连线将指向 ' + keepName + '，节点 ' + dropName + ' 会被删除。')) return;
  const edges = kg.edges;
  // 1) 重定向 drop 上的边到 keep
  for (const e of edges) {
    if (e.source === drop) e.source = keep;
    if (e.target === drop) e.target = keep;
  }
  // 2) 移除自环 + 去掉同两节点同关系重复边
  const seen = new Set();
  const kept = [];
  for (const e of edges) {
    if (e.source === e.target) continue;
    const key = Math.min(e.source, e.target) + '|' + Math.max(e.source, e.target) + '|' + e.rel;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(e);
  }
  // 3) 删除 drop 节点
  kg.nodes.splice(drop, 1);
  // 4) 索引重映射（大于 drop 的下标 -1）
  for (const e of kept) {
    if (e.source > drop) e.source--;
    if (e.target > drop) e.target--;
  }
  kg.edges = kept;
  kgGovDirty = true;
  const newKeep = drop < keep ? keep - 1 : keep;
  kgPick = newKeep;
  kgGovMsg('已合并：「' + keepName + '」保留，删除了「' + dropName + '」');
  const preferSub = kgMode === 'sub';
  kgGovRebuild(false);
  kgGovPick.keep = -1; kgGovPick.drop = -1;
  $('#kgGovKeepIn').value = ''; $('#kgGovDropIn').value = '';
  kgGovRefresh();
  if (preferSub && kgPick >= 0) { kgMode = 'sub'; kgBuildSub(); kgSetSubBtns(); kbRedraw(); }
  kbShowNodeInfo(newKeep);
  kgGovRefreshBtnState();
}
function kgGovAddEdgeRun() {
  const a = kgGovPick.ea, b = kgGovPick.eb;
  if (!kg || a < 0 || b < 0 || a === b) return;
  const rel = $('#kgGovERel').value || '相关';
  const dup = kg.edges.some((e) => (e.source === a && e.target === b || e.source === b && e.target === a) && e.rel === rel);
  if (dup) { kgGovMsg('该边已存在（' + rel + '）', true); return; }
  kg.edges.push({ source: a, target: b, rel });
  kgGovDirty = true;
  kgGovMsg('已新增边：' + kg.nodes[a].name + ' ——' + rel + '→ ' + kg.nodes[b].name);
  kgGovRebuild(false);
  kgGovPick.ea = -1; kgGovPick.eb = -1;
  $('#kgGovEAIn').value = ''; $('#kgGovEBIn').value = ''; $('#kgGovEAMatch').innerHTML = ''; $('#kgGovEBMatch').innerHTML = '';
  kgGovRefresh();
}
function kgGovDelEdge(ei) {
  if (!kg || ei < 0 || ei >= kg.edges.length) return;
  const e = kg.edges[ei];
  if (!kg.nodes[e.source] || !kg.nodes[e.target]) return;
  const label = kg.nodes[e.source].name + ' —' + e.rel + '→ ' + kg.nodes[e.target].name;
  if (!confirm('删除这条边？\n' + label)) return;
  kg.edges.splice(ei, 1);
  kgGovDirty = true;
  kgGovMsg('已删除边：' + label);
  kgGovRebuild(false);
  kgGovRenderEdges();
}
async function kgGovSave() {
  if (!window.kbAPI || !window.kbAPI.saveGraph) { kgGovMsg('仅桌面版支持保存图谱', true); return; }
  if (!adminUnlocked) {
    const w = $('#kgGovPwWrap');
    if (w) w.classList.remove('hidden');
    kgGovMsg('需要管理员权限才能保存', true);
    const pw = $('#kgGovPw');
    if (pw) pw.focus();
    return;
  }
  const g = { nodes: kg.nodes, edges: kg.edges, stats: { nodes: kg.nodes.length, edges: kg.edges.length } };
  let res;
  try { res = await window.kbAPI.saveGraph(g); } catch (err) { res = null; }
  if (res && res.ok) {
    kgGovDirty = false;
    kgGovMsg('已保存：' + res.nodes + ' 节点 / ' + res.edges + ' 边' + (res.filePath ? ' → ' + res.filePath : ''));
    // 同步顶部知识库统计
    try {
      const st = await window.kbAPI.stats();
      if (st && st.ok && st.graph) $('#kbStats').innerHTML = '<b>' + st.docs + '</b> 篇文档 · <b>' + st.chunks + '</b> 个片段 · 图谱 <b>' + st.graph.nodes + '</b> 节点 / <b>' + st.graph.edges + '</b> 边';
    } catch (err) { /* 忽略 */ }
  } else {
    kgGovMsg('保存失败：' + ((res && res.error) || '未知错误'), true);
  }
}
function kgGovUnlock() {
  const pw = $('#kgGovPw');
  if (!pw) return;
  if (pw.value === ADMIN_PASSWORD) {
    adminUnlocked = true;
    sessionStorage.setItem('pokemon-admin', '1');
    const w = $('#kgGovPwWrap');
    if (w) w.classList.add('hidden');
    kgGovMsg('已解锁，正在保存…');
    kgGovSave();
  } else {
    kgGovMsg('密码错误', true);
  }
}

// ---- 知识库事件绑定 ----
$('#kbQaBtn').onclick = kbAsk;
$('#kbQaInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); kbAsk(); } });
$('#kbQaChat').addEventListener('click', (e) => {
  // 常用问题快筛：一键填入并提问
  const chip = e.target.closest ? e.target.closest('.kb-chip') : null;
  if (chip) { $('#kbQaInput').value = chip.dataset.q || ''; kbAsk(); return; }
  const a = e.target.closest ? e.target.closest('a') : null;
  if (!a || !window.kbAPI) return;
  // 来源条目: 本地文档打开知识库文档, 外链交给系统浏览器
  if (a.dataset && a.dataset.uid) { openKbDoc(a.dataset.uid); e.preventDefault(); return; }
  const href = a.getAttribute('href') || '';
  if (/^https?:\/\//.test(href)) {
    if (window.kbAPI.openExternal) { window.kbAPI.openExternal(href); e.preventDefault(); }
    return;
  }
  // [n] 引用: 展开来源并高亮对应条目
  if (!a.classList.contains('cite')) return;
  const msg = a.closest('.msg');
  if (!msg) return;
  const det = msg.querySelector('details.sources');
  if (det) det.open = true;
  const t = msg.querySelector('#src-' + a.dataset.n);
  if (t) {
    t.scrollIntoView({ behavior: 'smooth', block: 'center' });
    t.classList.add('hl');
    setTimeout(() => t.classList.remove('hl'), 1400);
  }
  e.preventDefault();
});
$('#kbSearchBtn').onclick = kbSearch;
$('#kbSearchInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') kbSearch(); });
$('#kbGraphBtn').onclick = () => kbLocate($('#kbGraphInput').value.trim());
// ---- 图谱工具栏: 视图切换 / 聚焦子图深度 / 度数 / 重布局 / 重置 ----
function kgSetSubBtns() { const s1 = $('#kgSd1'), s2 = $('#kgSd2'); if (s1) s1.classList.toggle('on', kgSubDepth === 1); if (s2) s2.classList.toggle('on', kgSubDepth === 2); }
const kgVPart = $('#kgVPart'); if (kgVPart) kgVPart.onclick = () => kgSetView('part');
const kgVSub = $('#kgVSub'); if (kgVSub) kgVSub.onclick = () => kgSetView('sub');
const kgVForce = $('#kgVForce'); if (kgVForce) kgVForce.onclick = () => kgSetView('force');
const kgV3d = $('#kgV3d'); if (kgV3d) kgV3d.onclick = () => kgSetView('3d');
$('#kgSd1').onclick = () => { kgSubDepth = 1; if (kgMode === 'sub') kgBuildSub(); else if (kg) { kgMode = 'sub'; kgBuildSub(); kgSetSubBtns(); kbRedraw(); } kgSetSubBtns(); };
$('#kgSd2').onclick = () => { kgSubDepth = 2; if (kgMode === 'sub') kgBuildSub(); else if (kg) { kgMode = 'sub'; kgBuildSub(); kgSetSubBtns(); kbRedraw(); } kgSetSubBtns(); };
const kgDegCutInput = $('#kgDegCut'); if (kgDegCutInput) kgDegCutInput.addEventListener('input', kgDegInput);
const kgLayoutBtn = $('#kgLayoutBtn'); if (kgLayoutBtn) kgLayoutBtn.onclick = () => {
  if (!kg) return;
  if (kgMode === 'force') { kgAnchored.clear(); kgBuildForce(); }
  else if (kgMode === 'sub') kgBuildSub();
  else if (kgMode !== '3d') { kgInitLayout(); kgTouched = false; kgFitAll(); kbRedraw(); }
};
const kgResetBtn = $('#kgResetBtn'); if (kgResetBtn) kgResetBtn.onclick = () => {
  if (!kg) return;
  kgFilterNode.clear(); kgFilterRel.clear(); kgDegCut = 1; kgFilterVer++; kgClustCache = null; kgWarmEdgeGrid();
  const dc = $('#kgDegCut'); if (dc) dc.value = 1;
  const dv = $('#kgDegVal'); if (dv) dv.textContent = 1;
  kgBuildFilters();
  kgSetView('part');
  kgTouched = false; kgFitAll(); kbRedraw();
};
const kbGraphBack = $('#kbGraphBack');
if (kbGraphBack) kbGraphBack.onclick = () => switchKbTab('qa');
$('#kbGraphInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') kbLocate(e.target.value.trim()); });
$('#kbDocBack').onclick = kbDocBack;
document.querySelectorAll('.kb-tab[data-kbtab]').forEach((b) => { b.onclick = () => switchKbTab(b.dataset.kbtab); });
document.querySelectorAll('.tool-switch-btn').forEach((b) => { b.onclick = () => switchToolTab(b.dataset.tooltab); });
document.querySelectorAll('#toolsSubmenu .side-sub').forEach((b) => { b.onclick = () => switchToolTab(b.dataset.tooltab); });
document.querySelectorAll('#redSubmenu .side-sub').forEach((b) => { b.onclick = () => { switchView('main'); switchDexTab(b.dataset.dextab); }; });
const kbCanvas = $('#kbGraphCanvas');
kbCanvas.addEventListener('mousedown', kbGraphDown);
kbCanvas.addEventListener('mousemove', kbGraphMove);
window.addEventListener('mouseup', kbGraphUp);
kbCanvas.addEventListener('wheel', kbGraphWheel, { passive: false });
kbCanvas.addEventListener('dblclick', kbGraphDbl);
// ---- 文档视图（左侧「文档」菜单）绑定 ----
document.querySelectorAll('#docsSubmenu .side-sub').forEach((b) => { b.onclick = () => switchDocTab(b.dataset.doctab); });
document.querySelectorAll('#docsView .dex-tab[data-doctab]').forEach((b) => { b.onclick = () => switchDocTab(b.dataset.doctab); });
// ---- 知识图谱治理面板绑定 ----
const kgGovBtn = $('#kgGovBtn'); if (kgGovBtn) kgGovBtn.onclick = kgGovToggle;
const kgGovCloseBtn = $('#kgGovClose'); if (kgGovCloseBtn) kgGovCloseBtn.onclick = kgGovClose;
document.querySelectorAll('.kg-gov-tab').forEach((b) => { b.onclick = () => kgGovSwitchTab(b.dataset.gov); });
// 孤立点 tab：列表点击选中 + 搜索过滤 + 目标选择 + 关联
const kgGovIsoList = $('#kgGovIsoList');
if (kgGovIsoList) kgGovIsoList.addEventListener('click', (e) => {
  const el = e.target.closest('.kg-gov-iso');
  if (!el || !kg) return;
  kgGovPick.iso = +el.dataset.i;
  kgGovRefreshBtnState();
  kgGovRenderIsoList();
});
const kgGovIsoIn = $('#kgGovIsoIn');
if (kgGovIsoIn) kgGovIsoIn.addEventListener('input', kgGovRenderIsoList);
kgGovBindPick('#kgGovTgtIn', '#kgGovTgtMatch', 'tgt');
const kgGovIsoLink = $('#kgGovIsoLink'); if (kgGovIsoLink) kgGovIsoLink.onclick = kgGovLinkIso;
// 合并 tab：保留/移除 选择
kgGovBindPick('#kgGovKeepIn', '#kgGovKeepMatch', 'keep');
kgGovBindPick('#kgGovDropIn', '#kgGovDropMatch', 'drop');
const kgGovMergeBtn = $('#kgGovMergeBtn'); if (kgGovMergeBtn) kgGovMergeBtn.onclick = kgGovMerge;
// 边 tab：节点A/B 选择 + 新增 + 过滤
kgGovBindPick('#kgGovEAIn', '#kgGovEAMatch', 'ea');
kgGovBindPick('#kgGovEBIn', '#kgGovEBMatch', 'eb');
const kgGovAddEdge = $('#kgGovAddEdge'); if (kgGovAddEdge) kgGovAddEdge.onclick = kgGovAddEdgeRun;
const kgGovEdgeF = $('#kgGovEdgeF'); if (kgGovEdgeF) kgGovEdgeF.addEventListener('input', kgGovRenderEdges);
// 保存区：保存/解锁/回车
const kgGovSaveBtn = $('#kgGovSave'); if (kgGovSaveBtn) kgGovSaveBtn.onclick = kgGovSave;
const kgGovPwBtn = $('#kgGovPwBtn'); if (kgGovPwBtn) kgGovPwBtn.onclick = kgGovUnlock;
const kgGovPw = $('#kgGovPw');
if (kgGovPw) kgGovPw.addEventListener('keydown', (e) => { if (e.key === 'Enter') kgGovUnlock(); });

// 启动引导（置于文件末尾：确保所有顶层 let/const 已初始化，避免 TDZ）
bootstrap();
