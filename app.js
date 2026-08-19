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
const savedState = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
const oldCaught = JSON.parse(localStorage.getItem('pokemon-caught') || '[]');

// 全局收集状态：已获得列表。
let state = savedState || { caught: oldCaught };
// 赤红内「初始宝可梦」子标签默认显示"未获得"：新账号时等同全部宝可梦，被确认后即从列表消失。
let activeFilter = 'uncaught';
let query = '';
// 赤红内「全图鉴」子标签状态：未确认 / 已获得 + 类型 / 地区筛选 + 搜索。
let secondaryFilter = 'unconfirmed';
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

// 未确认集合动态计算：全图鉴（含管理新增/修改同步）中所有尚未捕获的宝可梦。一开始等于全部，确认后自动移出。
function getUnconfirmed() {
  const caught = getCaught();
  return new Set(resolveAllPokedex().filter((pokemon) => !caught.has(pokemon.id)).map((pokemon) => pokemon.id));
}

// 类型中文名转 CSS 类名（用于配色）。
function typeClass(name) {
  const map = { '一般': 'normal', '火': 'fire', '水': 'water', '电': 'electric', '草': 'grass', '冰': 'ice', '格斗': 'fighting', '毒': 'poison', '地面': 'ground', '飞行': 'flying', '超能': 'psychic', '虫': 'bug', '岩石': 'rock', '幽灵': 'ghost', '龙': 'dragon', '恶': 'dark', '钢': 'steel', '妖精': 'fairy' };
  return map[name] || 'normal';
}

// 统一生成精灵卡片（赤红图鉴列表用）。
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
// 未确认列表一开始包含全部宝可梦（即尚未捕获的），确认后自动移出。已获得单独查看。
function renderSecondary() {
  const caught = getCaught();
  const all = resolveAllPokedex();
  populateSecondarySelects();
  const pending = all.filter((pokemon) => !caught.has(pokemon.id));
  const obtained = all.filter((pokemon) => caught.has(pokemon.id));
  const tip = $('#secViewTip');
  if (tip) tip.textContent = `全图鉴共 ${all.length} 只宝可梦，按图鉴编号从小到大排列，初始全部处于“未确认”列表，点击卡片标记已确认后会自动移入“已获得”。`;

  document.querySelectorAll('#fullPanel .filter').forEach((button) => button.classList.toggle('active', button.dataset.secfilter === secondaryFilter));

  let list = secondaryFilter === 'caught' ? obtained : pending;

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
  $('#secondaryResultCount').textContent = `${list.length} 条`;

  // 全图鉴统一按图鉴编号从小到大排列。
  list = [...list].sort((a, b) => a.id.localeCompare(b.id));
  grid.innerHTML = list.map((pokemon) => cardHtml(pokemon, caught, 'obtained')).join('');

  // 点击卡片打开详情弹窗；点击右上角圆圈直接标记/取消。
  document.querySelectorAll('#secondaryCaughtGrid .card').forEach((card) => {
    card.onclick = () => openDetail(card.dataset.id);
    const toggle = card.querySelector('[data-toggle]');
    if (toggle) toggle.onclick = (event) => { event.stopPropagation(); toggleCaught(toggle.dataset.toggle); };
  });
}

// 全局重置：清空全部捕获记录，恢复初始状态（未确认 = 全部宝可梦）。
function resetAll() {
  if (!window.confirm('确定要全局重置吗？将清空全部捕获记录和未确认列表，此操作无法撤销。')) return;
  state = { caught: [] };
  activeFilter = 'uncaught';
  query = '';
  secondaryFilter = 'unconfirmed';
  secTypeFilter = '';
  secRegionFilter = '';
  secQuery = '';
  $('#searchInput').value = '';
  $('#secSearchInput').value = '';
  $('#secTypeSelect').value = '';
  $('#secRegionSelect').value = '';
  document.querySelectorAll('#startersPanel .filter').forEach((button) => button.classList.toggle('active', button.dataset.filter === activeFilter));
  document.querySelectorAll('#fullPanel .filter').forEach((button) => button.classList.toggle('active', button.dataset.secfilter === secondaryFilter));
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

// 打开详情弹窗：展示精灵信息与进化链，提供标记/取消按钮。
function openDetail(id) {
  const pokemon = byId(id) || list.find((p) => p.id === id);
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

  // 初始宝可梦子标签进度：基于生效列表（原清单 + 管理新增/修改）。
  const mainTotal = list.length;
  const mainCount = [...caught].filter((id) => list.some((pokemon) => pokemon.id === id)).length;
  const mainPercent = mainTotal ? Math.round((mainCount / mainTotal) * 100) : 0;
  $('#caughtCount').textContent = mainCount;
  $('#totalCount').textContent = mainTotal;
  $('#progressPercent').textContent = `${mainPercent}%`;
  $('#progressBar').style.width = `${mainPercent}%`;

  // 全图鉴子标签进度：基于同步合并后的完整全图鉴（含管理新增/修改）。
  const secAll = resolveAllPokedex();
  const secTotal = secAll.length;
  const secCount = [...caught].filter((id) => secAll.some((pokemon) => pokemon.id === id)).length;
  const secPercent = secTotal ? Math.round((secCount / secTotal) * 100) : 0;
  $('#secCaughtCount').textContent = secCount;
  $('#secTotalCount').textContent = secTotal;
  $('#secProgressPercent').textContent = `${secPercent}%`;
  $('#secProgressBar').style.width = `${secPercent}%`;

  $('#allCount').textContent = mainTotal;
  $('#caughtFilterCount').textContent = mainCount;
  $('#uncaughtCount').textContent = Math.max(0, mainTotal - mainCount);
  $('#resultTitle').textContent = activeFilter === 'caught' ? '已获得' : activeFilter === 'uncaught' ? '未获得' : '全部宝可梦';

  // 全图鉴徽标计数（纯数字，不渲染卡片，保证懒渲染下始终正确）。
  const pending = [...getUnconfirmed()].map(byId).filter(Boolean);
  const obtained = allSeed.filter((pokemon) => caught.has(pokemon.id));
  $('#unconfirmedBadge').textContent = pending.length;
  $('#secondaryUnconfirmedCount').textContent = pending.length;
  $('#secondaryCaughtCount').textContent = obtained.length;
}

// 赤红子标签切换：初始宝可梦（277 清单） / 全图鉴（602 全图鉴）。
function switchDexTab(tab) {
  document.querySelectorAll('#mainView .dex-tab').forEach((button) => button.classList.toggle('active', button.dataset.dextab === tab));
  $('#startersPanel').classList.toggle('hidden', tab !== 'starters');
  $('#fullPanel').classList.toggle('hidden', tab !== 'full');
  if (tab === 'full' && !secondaryViewRendered) {
    secondaryViewRendered = true;
    renderSecondary();
  }
}

function switchView(view) {
  document.querySelectorAll('.side-link').forEach((link) => link.classList.toggle('active', link.dataset.view === view));
  $('#mainView').classList.toggle('hidden', view !== 'main');
  $('#kingView').classList.toggle('hidden', view !== 'king');
  if (view === 'king' && !kingRendered) {
    kingRendered = true;
    renderKing();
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
$('#adminListSearch').oninput = (event) => renderAdminList(event.target.value);
$('#adminNewBtn').onclick = resetAdminForm;
$('#adminSaveBtn').onclick = saveAdminEntry;
$('#adminExportBtn').onclick = exportDataFile;
$('#adminCancelBtn').onclick = closeAdminModal;

$('#modalClose').onclick = closeModal;
$('#modalBackdrop').onclick = closeModal;
$('#resetBtn').onclick = resetAll;
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') { closeModal(); closeAdminModal(); } });

document.querySelectorAll('.side-link').forEach((link) => { link.onclick = () => switchView(link.dataset.view); });
document.querySelectorAll('#mainView .dex-tab').forEach((button) => { button.onclick = () => switchDexTab(button.dataset.dextab); });
$('#searchInput').oninput = (event) => { query = event.target.value.trim(); render(); };
$('#secSearchInput').oninput = (event) => { secQuery = event.target.value.trim(); renderSecondary(); };
document.querySelectorAll('#startersPanel .filter').forEach((button) => { button.onclick = () => { document.querySelector('#startersPanel .filter.active').classList.remove('active'); button.classList.add('active'); activeFilter = button.dataset.filter; render(); }; });
document.querySelectorAll('#fullPanel .filter').forEach((button) => { button.onclick = () => { document.querySelector('#fullPanel .filter.active').classList.remove('active'); button.classList.add('active'); secondaryFilter = button.dataset.secfilter; renderSecondary(); }; });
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

// 启动引导（置于文件末尾：确保所有顶层 let/const 已初始化，避免 TDZ）
bootstrap();
