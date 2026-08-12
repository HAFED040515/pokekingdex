// 主界面数据：捕捉顺序表中的 290 只精灵。
const seed = Array.isArray(window.POKEMON_DATA) ? window.POKEMON_DATA : [];

// 副界面数据：完整全图鉴中的 602 只精灵，只用于查找进化形态和展示同步结果。
const allSeed = Array.isArray(window.ALL_POKEMON_DATA) ? window.ALL_POKEMON_DATA : seed;

const SAVE_KEY = 'pokemon-state';
const CHAIN_CACHE_KEY = 'pokemon-evolution-chains';
const savedState = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
const oldCaught = JSON.parse(localStorage.getItem('pokemon-caught') || '[]');

// 全局收集状态：已获得列表、未确认进化形态列表及触发来源。
let state = savedState || { caught: oldCaught, unconfirmed: [], unconfirmedSources: {} };
let activeFilter = 'all';
let secondaryFilter = 'unconfirmed';
let secTypeFilter = '';
let secRegionFilter = '';
let query = '';

// 记录副界面是否已渲染过卡片（懒渲染用），避免启动时全量解码副界面图片。
let secondaryViewRendered = false;

const $ = (selector) => document.querySelector(selector);

function saveState() {
  localStorage.setItem(SAVE_KEY, JSON.stringify(state));
}

function getCaught() {
  return new Set(state.caught || []);
}

function getUnconfirmed() {
  return new Set(state.unconfirmed || []);
}

// 记录每个未确认进化形态由哪些已获得精灵触发，支持取消时准确回滚。
function getUnconfirmedSources() {
  if (!state.unconfirmedSources) {
    state.unconfirmedSources = {};
    (state.unconfirmed || []).forEach((id) => { state.unconfirmedSources[id] = []; });
  }
  return state.unconfirmedSources;
}

// 根据来源关系重新生成未确认编号列表，并排除已经确认获得的精灵。
function syncUnconfirmed() {
  const caught = getCaught();
  const sources = getUnconfirmedSources();
  Object.keys(sources).forEach((pendingId) => {
    sources[pendingId] = sources[pendingId].filter((sourceId) => caught.has(sourceId));
    if (!sources[pendingId].length || caught.has(pendingId)) delete sources[pendingId];
  });
  state.unconfirmed = Object.keys(sources);
  saveState();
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

// 在完整 602 条数据中查找编号对应的精灵。
function byId(id) {
  return allSeed.find((pokemon) => String(pokemon.id).replace(/^0+/, '') === String(id).replace(/^0+/, ''));
}

// 统一精灵编号格式为三位补零字符串（如 "084"），保证与 caught 列表、数据文件中的 id 一致。
function normId(id) {
  return String(id).replace(/^0+/, '').padStart(3, '0');
}

function filteredMainList() {
  const caught = getCaught();
  return seed.filter((pokemon) => {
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

// 统一生成精灵卡片，主界面和副界面复用同一套展示样式。
function cardHtml(pokemon, caught, mode = 'main') {
  const image = imageUrl(pokemon);
  const isCaught = caught.has(pokemon.id);
  const mark = mode === 'unconfirmed' ? (isCaught ? '✓' : '!') : (isCaught ? '✓' : '·');
  return `<article class="card ${isCaught ? 'caught' : 'uncaught'}" data-id="${pokemon.id}">
    <div class="card-top"><span class="number">#${pokemon.id}</span><span class="check" data-toggle="${pokemon.id}" title="点击标记已确认">${mark}</span></div>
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
  // 副界面仅在切换时渲染（懒渲染），避免启动时全量解码 602 张图片拖慢打开速度。
  if (secondaryViewRendered) renderSecondary();
  updateStats();
}

// 填充副界面的类型 / 地区下拉选项（仅当为空时填充一次，保留用户选择）。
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

// 副界面“全图鉴”展示全部 602 只，支持按 未确认/全部/已获得/未获得 筛选。点击卡片可标记或取消确认。
function renderSecondary() {
  const caught = getCaught();
  const all = allSeed;
  populateSecondarySelects();
  const pending = [...getUnconfirmed()].map(byId).filter(Boolean).filter((pokemon) => !caught.has(pokemon.id));
  const obtained = all.filter((pokemon) => caught.has(pokemon.id));
  const uncaught = all.filter((pokemon) => !caught.has(pokemon.id));

  document.querySelectorAll('#secondaryView .filter').forEach((button) => button.classList.toggle('active', button.dataset.secfilter === secondaryFilter));

  let list = all;
  if (secondaryFilter === 'unconfirmed') list = pending;
  else if (secondaryFilter === 'caught') list = obtained;
  else if (secondaryFilter === 'uncaught') list = uncaught;

  // 按类型 / 地区进一步过滤。
  if (secTypeFilter || secRegionFilter) {
    list = list.filter((pokemon) => {
      const types = pokemon.types || [];
      return (!secTypeFilter || types.includes(secTypeFilter)) && (!secRegionFilter || (pokemon.region || '') === secRegionFilter);
    });
  }

  const grid = $('#secondaryCaughtGrid');
  $('#secondaryCaughtEmpty').classList.toggle('hidden', list.length > 0);
  $('#secondaryResultCount').textContent = `${list.length} 条`;

  const renderFlat = () => {
    grid.innerHTML = `<div class="dex-grid">${list.map((pokemon) => cardHtml(pokemon, caught, 'obtained')).join('')}</div>`;
    $('#secRegionNav').classList.add('hidden');
  };

  // 分组视图：把地区为空的进化形态归入“进化”，其余按地区归类，并生成锚点导航。
  const renderGrouped = () => {
    const groups = {};
    list.forEach((pokemon) => {
      let key = pokemon.region && pokemon.region.trim() ? pokemon.region : (pokemon.obtain === '进化' ? '进化' : '未分类');
      groups[key] = groups[key] || [];
      groups[key].push(pokemon);
    });
    const keys = Object.keys(groups).sort((a, b) => (a === '进化' ? 1 : b === '进化' ? -1 : a.localeCompare(b, 'zh')));

    const nav = $('#secRegionNav');
    if (keys.length > 1) {
      nav.classList.remove('hidden');
      nav.innerHTML = keys.map((key) => `<button class="region-chip" data-region="${encodeURIComponent(key)}">${key}</button>`).join('');
      nav.querySelectorAll('.region-chip').forEach((chip) => { chip.onclick = () => { const el = $('[data-region-id="' + chip.dataset.region + '"]'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }; });
    } else nav.classList.add('hidden');

    grid.innerHTML = keys.map((key) => `
      <div class="region-group" data-region-id="${encodeURIComponent(key)}">
        <div class="region-title"><h3>${key}</h3><span>${groups[key].length} 只</span></div>
        <div class="dex-grid">${groups[key].map((pokemon) => cardHtml(pokemon, caught, 'obtained')).join('')}</div>
      </div>`).join('');
  };

  // 未确认数量较少时平铺展示；其余筛选按地区分组便于浏览全图鉴。
  if (secondaryFilter === 'unconfirmed') renderFlat();
  else renderGrouped();

  // 副界面点击卡片打开详情弹窗；点击右上角圆圈直接标记/取消。
  document.querySelectorAll('#secondaryCaughtGrid .card').forEach((card) => {
    card.onclick = () => openDetail(card.dataset.id);
    const toggle = card.querySelector('[data-toggle]');
    if (toggle) toggle.onclick = (event) => { event.stopPropagation(); toggleCaught(toggle.dataset.toggle); };
  });
}

function toggleCaught(id) {
  const caught = getCaught();
  const sources = getUnconfirmedSources();
  caught.has(id) ? caught.delete(id) : caught.add(id);
  state.caught = [...caught];
  if (!caught.has(id)) {
    // 取消精灵时，将它从所有进化形态的来源中移除。
    Object.keys(sources).forEach((pendingId) => {
      sources[pendingId] = sources[pendingId].filter((sourceId) => sourceId !== id);
    });
  } else {
    // 精灵确认获得后，不能再出现在未确认列表中。
    delete sources[id];
  }
  syncUnconfirmed();
  render();

  // 只在新增捕获时查询进化链，避免取消捕获时产生网络请求。
  if (caught.has(id)) discoverEvolutionChain(id);
}

// 从本地 evolution-data.js 获取标准进化链（完全离线），并把 602 条全图鉴中后续形态加入未确认。
function discoverEvolutionChain(id) {
  const baseId = normId(id); // 统一为 "084" 形式
  const chainIds = (window.EVOLUTION_CHAINS && window.EVOLUTION_CHAINS[baseId]) || null;
  if (!chainIds) return;

  // 写入本地缓存，供详情页快速渲染。
  const cache = JSON.parse(localStorage.getItem(CHAIN_CACHE_KEY) || '{}');
  cache[baseId] = chainIds;
  localStorage.setItem(CHAIN_CACHE_KEY, JSON.stringify(cache));

  const caught = getCaught();
  const sources = getUnconfirmedSources();
  chainIds.filter((chainId) => chainId !== baseId).forEach((chainId) => {
    const match = byId(chainId);
    if (match && !caught.has(match.id)) {
      if (!sources[match.id]) sources[match.id] = [];
      if (!sources[match.id].includes(baseId)) sources[match.id].push(baseId);
    }
  });
  // 同一进化形态可能由多个来源触发，全部来源都会保留。
  syncUnconfirmed();
  renderSecondary();
  updateStats(); // 未确认数量变化后同步刷新全图鉴徽标数字。
}

// 打开详情弹窗：展示精灵信息与进化链，提供标记/取消按钮。
function openDetail(id) {
  const pokemon = byId(id) || seed.find((p) => p.id === id);
  if (!pokemon) return;
  const caught = getCaught();
  const isCaught = caught.has(pokemon.id);
  const image = imageUrl(pokemon);
  const regionText = pokemon.obtain === '进化' ? '进化' : (pokemon.region || '地区未知');
  const imgTag = image ? `<img src="${image}" data-remote="${remoteImageUrl(pokemon)}" alt="${pokemon.name || '宝可梦'}" onerror="if(this.dataset.remote && this.src.indexOf(this.dataset.remote) < 0){this.src=this.dataset.remote}else{this.parentElement.classList.add('image-failed');this.remove()}">` : '<span>?</span>';

  $('#modalBody').innerHTML = `
    <div class="modal-icon">${imgTag}</div>
    <div class="modal-number">#${pokemon.id}</div>
    <h2 id="detailName">${pokemon.name || '未命名宝可梦'}</h2>
    <div class="modal-meta">${(pokemon.types || []).map((t) => `<span class="modal-tag type type-${typeClass(t)}">${t}</span>`).join('')}<span class="modal-tag">${regionText}</span><span class="modal-tag">${pokemon.location || '地点未知'}</span></div>
    <div class="modal-evo"><h3>进化链</h3><div class="evo-row" id="modalEvoRow"><span class="modal-hint">加载中…</span></div></div>
    <div class="modal-action"><button class="modal-btn primary" id="modalToggleCaught">${isCaught ? '取消已确认' : '标记已确认'}</button></div>
  `;

  openModal();
  $('#modalToggleCaught').onclick = () => { toggleCaught(pokemon.id); closeModal(); };
  renderEvolutionChain(pokemon);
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
    row.querySelectorAll('.evo-node').forEach((node) => { node.onclick = () => openDetail(node.dataset.evoid); });
  };

  if (chainIds) {
    renderRow(chainIds);
  } else {
    row.innerHTML = '<span class="modal-hint">暂无进化链数据</span>';
  }
}

function updateStats() {
  const caught = getCaught();
  // 主界面进度条：基于 290 只。
  const mainTotal = seed.length;
  const mainCount = [...caught].filter((id) => seed.some((pokemon) => pokemon.id === id)).length;
  const mainPercent = mainTotal ? Math.round((mainCount / mainTotal) * 100) : 0;
  $('#caughtCount').textContent = mainCount;
  $('#totalCount').textContent = mainTotal;
  $('#progressPercent').textContent = `${mainPercent}%`;
  $('#progressBar').style.width = `${mainPercent}%`;

  // 副界面进度条：基于完整 602 只全图鉴。
  const secTotal = allSeed.length;
  const secCount = [...caught].filter((id) => allSeed.some((pokemon) => pokemon.id === id)).length;
  const secPercent = secTotal ? Math.round((secCount / secTotal) * 100) : 0;
  $('#secCaughtCount').textContent = secCount;
  $('#secTotalCount').textContent = secTotal;
  $('#secProgressPercent').textContent = `${secPercent}%`;
  $('#secProgressBar').style.width = `${secPercent}%`;

  $('#allCount').textContent = mainTotal;
  $('#caughtFilterCount').textContent = mainCount;
  $('#uncaughtCount').textContent = Math.max(0, mainTotal - mainCount);
  $('#resultTitle').textContent = activeFilter === 'caught' ? '已获得' : activeFilter === 'uncaught' ? '未获得' : '全部宝可梦';

  // 副界面徽标计数（纯数字，不渲染卡片，保证懒渲染下始终正确）。
  const pending = [...getUnconfirmed()].map(byId).filter(Boolean).filter((pokemon) => !caught.has(pokemon.id));
  const obtained = allSeed.filter((pokemon) => caught.has(pokemon.id));
  const uncaught = allSeed.filter((pokemon) => !caught.has(pokemon.id));
  $('#unconfirmedBadge').textContent = pending.length;
  $('#secondaryUnconfirmedCount').textContent = pending.length;
  $('#secondaryAllCount').textContent = allSeed.length;
  $('#secondaryCaughtCount').textContent = obtained.length;
  $('#secondaryUncaughtCount').textContent = uncaught.length;
}

function switchView(view) {
  document.querySelectorAll('.side-link').forEach((link) => link.classList.toggle('active', link.dataset.view === view));
  $('#mainView').classList.toggle('hidden', view !== 'main');
  $('#secondaryView').classList.toggle('hidden', view !== 'secondary');
  if (view === 'secondary' && !secondaryViewRendered) {
    secondaryViewRendered = true;
    renderSecondary();
  }
}

$('#modalClose').onclick = closeModal;
$('#modalBackdrop').onclick = closeModal;
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeModal(); });

document.querySelectorAll('.side-link').forEach((link) => { link.onclick = () => switchView(link.dataset.view); });
$('#searchInput').oninput = (event) => { query = event.target.value.trim(); render(); };
document.querySelectorAll('#mainView .filter').forEach((button) => { button.onclick = () => { document.querySelector('#mainView .filter.active').classList.remove('active'); button.classList.add('active'); activeFilter = button.dataset.filter; render(); }; });
document.querySelectorAll('#secondaryView .filter').forEach((button) => { button.onclick = () => { document.querySelector('#secondaryView .filter.active').classList.remove('active'); button.classList.add('active'); secondaryFilter = button.dataset.secfilter; render(); }; });
$('#secTypeSelect').onchange = (event) => { secTypeFilter = event.target.value; render(); };
$('#secRegionSelect').onchange = (event) => { secRegionFilter = event.target.value; render(); };
render();
