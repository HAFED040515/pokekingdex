# 宝可梦天王图鉴（PokeKingDex）· 数据模型参考

> 描述各数据文件的字段结构与生成方式，供数据维护与二次开发查阅。配合 [架构文档](./ARCHITECTURE.md) 与 [开发指南](./DEVELOPMENT.md)。

---

## 1. 图鉴数据（渲染进程全局变量）

### 1.1 `pokemon-data.js` → `window.POKEMON_DATA`（初始宝可梦 277）

捕捉顺序表中的初始宝可梦清单，管理与导出工具基于此。

```js
window.POKEMON_DATA = [
  { "id": "084", "name": "嘟嘟", "region": "关都", "location": "18号道路", "obtain": "常见" }
]
```

| 字段 | 类型 | 说明 |
| ---- | ---- | ---- |
| `id` | string | 全国图鉴编号，三位补零（如 `"084"`） |
| `name` | string | 中文名 |
| `region` | string | 地区：关都/城都/丰缘/神奥/合众 |
| `location` | string | 获取地点（含道路编号，用于排序） |
| `obtain` | string | 获取难度：常见/非常/香水/进化 等 |

### 1.2 `all-pokemon-data.js` → `window.ALL_POKEMON_DATA`（全图鉴 602）

赤红图鉴主体，含属性。

```js
window.ALL_POKEMON_DATA = [
  { "id": "001", "name": "妙蛙种子", "region": "关都", "location": "常磐森林",
    "obtain": "香水", "types": ["草", "毒"] }
]
```

字段同 1.1，额外：

| 字段 | 类型 | 说明 |
| ---- | ---- | ---- |
| `types` | string[] | 属性数组（如 `["草","毒"]`），用于类型筛选 |

> 主列表 `buildMainList()` = 原清单（剔除 `__removed`）+ 管理覆盖（`localStorage.pokemon-overrides`），按地区世代序、道路编号升序排序。

### 1.3 `evolution-data.js` → `window.EVOLUTION_CHAINS`（1–5 代，001–649）

```js
window.EVOLUTION_CHAINS = {
  "001": ["001","002","003"], "025": ["172","025","026"], ...
}
```

- 键：三位补零编号；值：所属进化家族完整顺序（基态在前）。
- 完全离线可用，不回退 PokeAPI。

### 1.4 管理员覆盖（`localStorage['pokemon-overrides']`）

```json
{ "025": { "id":"025", "name":"皮卡丘", "types":["电"] }, "__removed": ["084"] }
```

- 普通键：按 `id` 覆盖/新增图鉴条目；`__removed`：被删除的 `id` 集合。

---

## 2. 天王数据（king/）

### 2.1 `king-data.js` → `window.KING_REGIONS` + `window.KING_DATA`

由 `python/PokeKING/pokeking_kings.json` 经 `tools/build-king-data.js` 生成（**勿手改**）。

```js
window.KING_REGIONS = [ { "id":"关都", "name":"关都", "img":"images/area/kanto.png" }, ... ]
window.KING_DATA = [
  { "id":1, "name":"科拿", "areaCode":"GUANDU", "areaName":"关都",
    /* teams / pokemon / strategies ... */ }
]
```

| 顶层字段 | 说明 |
| ---- | ---- |
| `KING_REGIONS[].id` | 地区中文名（关都/城都/丰缘/神奥/合众） |
| `KING_REGIONS[].img` | 地区标志图（官方立绘） |
| `KING_DATA[].id` | 天王序号（1–25，按世代顺序） |
| `KING_DATA[].name` | 天王姓名 |
| `KING_DATA[].areaCode` | 地区代码（GUANDU/CHENGDU/FENGYUAN/SHENAO/HEZHONG） |
| `KING_DATA[].areaName` | 地区中文名 |
| `KING_DATA[].teams[]` | 队伍（含精灵明细：特性/道具/技能） |
| `KING_DATA[].pokemon[]` | 精灵策略（递进策略树：根卡总策略 + 分支节点 + 叶子） |

- 规模：5 地区 / 25 天王 / 663 条精灵策略。
- 在线更新结果落在用户数据目录 `king-cache.json`，指纹（SHA-256 前 16 位）比对后覆盖内置数据。

### 2.2 `king-npcs.json`（25 位元信息）

```json
[ { "id":1, "name":"科拿", "areaCode":"GUANDU", "areaName":"关都" }, ... ]
```

用于天王列表渲染与邀请码抓取时的 NPC 路由。

### 2.3 `king-img-map.json`（天王精灵配图映射，222 张）

```json
{ "椰蛋树": "images/pokemon/exeggutor.png", "快龙": "images/pokemon/dragonite.png", ... }
```

- 键：中文名；值：本地图片路径。
- 在线更新抓取的新精灵按名字补图；缺失时显示名称首字占位。

---

## 3. 工具数据 `tools-data.js` → `window.TOOLS_DATA`

PokeMMO 攻略帖整理（TM/技能机、重要道具、城都 FAQ）。

```js
window.TOOLS_DATA = {
  updated: "2026-08-20",
  sources: [ { name, url }, ... ],
  tm:    [ { region:"关都", gen:1, items:[ { name:"HM01 居合斩", how:"..." } ] } ],
  keyitem:[ { region, gen, items:[ { name, how, cat? } ] } ],
  faq:   [ { q, a } ]   // 城都帖常见问题
}
```

- `tm`：TM/HM 技能机获取清单，按地区（对应世代）分组。
- `keyitem`：重要道具清单，`cat` 为帖子分类。
- `faq`：城都帖常见问题与笔记。

---

## 4. 知识库数据（`kb/`，主进程）

| 文件 | 规模 / 结构 | 用途 |
| ---- | ---- | ---- |
| `aliases.json` | `aliases` 映射表 | 别名归一（皮神→皮卡丘、mega→超级进化） |
| `graph.json` | 4211 节点 / 88292 边 | 知识图谱（关系：属性/特性/进化/树果属性/相关/招式） |
| `graph.json.gz` | 同上 gzip | 备份/传输 |
| `kb-index.json` | ~52MB，4505 文档 / 44447 小节 | BM25 检索索引 |
| `img_map.json` | 文档配图映射 | 文档内插图定位 |
| `typechart.json` | 属性克制表 | 类型聚合 `typeView` |
| `raw/` | 原始 md 文档 | 源数据（extraResources，不进 asar） |
| `img/` | 文档图片 | 同上 |

### 4.1 图谱节点 / 边模型（graph.json）

- **节点**：`{ id, name, type(分类), ... }`；`type` 含宝可梦/招式/特性/道具/地点/树果等。
- **边**：`{ source, target, rel }`；`rel` ∈ 属性(2416) / 特性(2556) / 进化(447) / 树果属性(36) / 相关(20569) / 招式(62268)。
- 治理保证：孤立节点 0、重名/重复节点 0。
- v1.5.7 渲染优化：边按 ~40×30 世界坐标网格分桶缓存 `Path2D`；进化边（447 条）单独 `Int32Array` 索引。

### 4.2 检索与问答

- `search(q, topK)`：本地分词 + BM25，返回命中小节与摘要（`snippet`）。
- `qa(q)`：清洗 → 实体归一（`normalizeEntity`/`ndexPick`）→ BM25 → 招式/特性效果段注入（`effectByDoc`）→ subgraph → DeepSeek 生成（`dsFetchOnce`，并发队列 `dsQ/dsPump`）→ `{ text, refs[], subgraph }`。
- 引用格式：`[编号]` 对应 `kb:doc` 文档 uid；不相关时 `extSearch` 在线兜底。

---

## 5. 用户数据（运行时生成，不入库）

| 文件 | 位置 | 内容 |
| ---- | ---- | ---- |
| `pokemon-data.json` | `<数据目录>` | 图鉴捕获进度（合并多来源） |
| `king-cache.json` | `<数据目录>` | 天王在线更新缓存（含指纹） |
| `graph.json` | `<数据目录>` | 图谱治理覆盖（优先于 asar） |
| `kb-config.json` | `<数据目录>` | `{ "deepseek_api_key": "sk-xxxx" }` |

`<数据目录>`：开发 `.userdata/`；打包便携 `exe同级/data/`（不可写回退 `%APPDATA%\宝可梦天王图鉴`）。

---

## 6. 图片资源（`images/`）

```
images/
├─ pokemon/   全图鉴精灵立绘（001.png 起，按编号）
├─ king/      23 张训练家人物头像（天王列表标志）+ 222 张天王精灵配图
├─ area/      5 张地区标志（kanto/johto/hoenn/sinnoh/unova.png）
└─ icon.png   应用图标（manifest + 打包 icon）
```

图片降级策略：本地图片优先 → 缺失回退 PokeAPI 官方立绘 → 再失败显示占位符/名称首字。

---

## 7. 数据血缘与重建链

```
python/PokeKING/pokeking_kings.json
        │ tools/build-king-data.js
        ▼
   king-data.js (KING_DATA / KING_REGIONS)        ── 勿手改，改源重建

kb/raw/*.md (+ aliases / typechart)
        │ scripts/sync-kb.js  (npm run sync:kb)
        ▼
   kb-index.json (BM25) + graph.json (图谱) + img_map.json

图鉴清单 (手工维护)
        ▼
   pokemon-data.js / all-pokemon-data.js / evolution-data.js

运行时在线抓取 (king:update)  →  king-cache.json (用户目录，覆盖内置)
```

---

> 相关文档：[架构文档 ARCHITECTURE.md](./ARCHITECTURE.md) · [开发指南 DEVELOPMENT.md](./DEVELOPMENT.md) · [文档总览 INDEX.md](./INDEX.md)
