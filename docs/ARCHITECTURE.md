# 宝可梦天王图鉴（PokeKingDex）· 系统架构文档

> 版本基线：v1.5.7（2026-08-24）｜ 仓库：https://gitee.com/HAFEDD/poke-king-dex
> 本文描述当前代码（`electron-main.js` / `preload.js` / `app.js` / `kb.js` / `sw.js` / `index.html` / `styles.css` 及数据文件）的真实结构与设计意图，可作为二次开发与重构的权威参考。

---

## 1. 产品定位与能力全景

PokeKingDex 是**宝可梦图鉴查询 + 天王（Elite Four / 馆主）应对策略**工具，同一套前端代码可运行于两种形态：

| 形态 | 入口 | 在线更新 | 知识库问答（DeepSeek） | 备注 |
| ---- | ---- | -------- | ----------------------- | ---- |
| 桌面应用（Electron 31） | `npm start` / 打包 exe | ✅ 邀请码在线抓取 | ✅ 仅桌面版 | 主进程具备网络与文件系统能力 |
| 网页（PWA） | 任意静态服务器 | ❌ 仅内置数据 | ❌ 浏览器不支持 | Service Worker 离线缓存 |

四大功能域：

1. **赤红（图鉴）**：`初始宝可梦` 277 只捕捉进度 + `全图鉴` 602 只；支持捕获标记、搜索、类型/地区筛选、全局重置、管理员数据增改。
2. **天王对策**：关都/城都/丰缘/神奥/合众 5 地区 25 位天王、663 条精灵策略（阵容 + 递进策略树 + 技能/特性/道具）；支持邀请码在线更新，内置数据离线兜底。
3. **知识库（52poke-kb 移植，仅桌面版）**：问答（BM25 本地检索 + DeepSeek 生成 + `[编号]` 引用）、全文检索（4505 文档 / 44447 小节）、知识图谱（4211 节点 / 88292 边，四视图）。
4. **工具 + 五地区攻略**：TM/技能机与重要道具清单、PokeMMO 论坛攻略帖应用内爬取展示。

---

## 2. 技术栈与运行形态

```
Electron 31.7.7（主进程 = Node.js，渲染进程 = Chromium）
├─ 渲染层：原生 HTML + CSS + 原生 JavaScript（无框架、无打包器）
│   └─ app.js（单文件 3274 行，承载全部 UI 与交互逻辑）
├─ 主进程层：electron-main.js + kb.js（知识库检索/生成模块）
├─ 桥接层：preload.js（contextBridge 暴露 dexAPI/kingAPI/kbAPI/docAPI）
├─ 离线层：sw.js（Service Worker，PWA 缓存）+ manifest.json
└─ 打包层：electron-builder（NSIS，x64，asar 内联 + extraResources 外置 kb/raw、kb/img）
```

设计取舍（来自代码注释与历史提交）：

- **无前端框架**：图鉴/天王/知识库均为数据驱动渲染，单文件 `app.js` 通过 `data-view` 切换视图，避免构建链路复杂度，便于 PWA 直出。
- **主进程承担重活**：知识库 BM25 索引（~52MB `kb-index.json`）、图谱（~4.5MB `graph.json`）、DeepSeek 调用、邀请码抓取均在主进程，渲染进程只做展示；大索引在窗口显示后 600ms 后台预热，避免阻塞首屏。
- **禁用硬件加速**（`app.disableHardwareAcceleration()`）：规避 GPU 进程在受限终端沙箱下崩溃，改用软件渲染。

---

## 3. 进程模型与进程间通信（IPC）

### 3.1 三层结构

```
┌───────────────────────────────────────────────────────────┐
│ 主进程 (electron-main.js)                                   │
│  • 用户数据目录解析 / 旧版数据迁移                           │
│  • 邀请码抓取（king:update，登录→绑定→25天王循环）          │
│  • 知识库模块 kb.js（BM25 / DeepSeek / 图谱 IO）            │
│  • 协议拦截 file:// 桥接 asar 外置 kb 资源                   │
│  • IPC handlers（dex:/king:/kb:/app:）                      │
└───────────────┬───────────────────────────┬───────────────┘
                │ ipcMain.handle / ipcRenderer  │
                ▼                              ▼
┌──────────────────────────┐      ┌──────────────────────────────┐
│ preload.js (contextBridge)│      │ 渲染进程 (index.html + app.js) │
│  dexAPI / kingAPI /       │      │  UI 渲染、交互、进度监听        │
│  kbAPI / docAPI           │      │  window.dexAPI/kingAPI/...      │
└──────────────────────────┘      └──────────────────────────────┘
```

- **contextIsolation: true**、**nodeIntegration: false**：渲染进程不直接持有 Node 能力，所有敏感操作经 `preload.js` 的 `contextBridge` 白名单接口代理，杜绝 XSS → RCE。
- `preload.js` 暴露四个命名空间：`dexAPI`（图鉴持久化）、`kingAPI`（天王在线更新 + 缓存）、`kbAPI`（知识库问答/检索/图谱/文档）、`docAPI`（项目文档读取）。

### 3.2 IPC 契约（主进程 ←→ 渲染进程）

| 通道 | 方向 | 入参 | 返回 | 职责 |
| ---- | ---- | ---- | ---- | ---- |
| `dex:read-data` | 渲染→主 | — | 合并后的图鉴数据 | 读取并合并多来源图鉴数据（`mergeDataSources`） |
| `dex:write-data` | 渲染→主 | payload | ok | 写入用户图鉴数据（`pokemon-data.json`） |
| `dex:save-data-file` | 渲染→主 | payload | ok | 导出数据文件 |
| `king:read-cache` | 渲染→主 | — | 完整 kings 缓存 | 读取在线更新缓存（含大数据） |
| `king:status` | 渲染→主 | — | 元信息 | 邀请码/更新时间/指纹（不含大数据） |
| `king:update` | 渲染→主 | invite | 启动后台抓取 | 提交邀请码并开始在线更新 |
| `king:cancel` | 渲染→主 | — | ok | 取消抓取 |
| `king:progress` / `king:done` | 主→渲染 | — | 推送 | 抓取进度/完成事件（`kingAPI.onProgress/onDone` 订阅） |
| `kb:qa` | 渲染→主 | question | 回答+引用 | BM25 检索 + DeepSeek 生成 |
| `kb:search` | 渲染→主 | q, topK | 命中列表 | 本地全文检索 |
| `kb:ext-search` | 渲染→主 | q, limit | 在线结果 | 本地不相关时在线百科兜底 |
| `kb:stats` | 渲染→主 | — | 统计 | 文档/小节/节点边数 |
| `kb:graph` | 渲染→主 | — | graph.json | 读取知识图谱（优先用户数据目录覆盖） |
| `kb:save-graph` | 渲染→主 | graph | ok | 保存治理后的图谱 |
| `kb:doc` | 渲染→主 | uid | md/html | 知识库文档渲染 |
| `kb:typeview` | 渲染→主 | name | 聚合 | 按类型聚合的宝可梦列表 |
| `kb:open-external` | 渲染→主 | url | — | `shell.openExternal` 打开外链 |
| `kb:fetch-guide` | 渲染→主 | url, force | html | 五地区攻略帖爬取（`guide-fetch.js`） |
| `app:read-doc` | 渲染→主 | name | {title, md} | 读取项目文档（README / 架构文档等） |

> 浏览器（PWA）形态下无主进程，`kingAPI`/`kbAPI` 不可用；代码通过 `window.dexAPI`/`window.kingAPI` 存在性判断降级（如 `switchDocTab` 在无 `docAPI` 时回退 README）。

---

## 4. 渲染进程模块划分（app.js）

`app.js` 为单文件、按 `// ====` 注释分区的强聚合结构，主要模块：

| 行区 | 模块 | 职责 |
| ---- | ---- | ---- |
| 7–160 | 数据管理 | 管理员覆盖（`pokemon-overrides`，密码 `clearlove777`）、主列表构建（地区世代序 + 道路编号排序） |
| 161–574 | 赤红图鉴 | 捕捉进度同步、初始/全图鉴双标签渲染、搜索/筛选/重置 |
| 575–717 | 管理模式 | 密码校验后新增/修改/删除图鉴条目 |
| 718–874 | 五地区攻略 | 右侧视图，调用 `kb:fetch-guide` 爬取论坛帖 |
| 875–1180 | 天王对策 | 地区首页→天王列表→详情（精灵图片条 + 递进策略树 + 队伍置底） |
| 1181–1284 | 邀请码在线更新 | 仅首页，桌面版；绑定/更新/取消 + 指纹比对 |
| 1285–1462 | 知识库入口 | 问答/检索/图谱三标签切换 |
| 1463–1537 | 文档菜单 | 读取并渲染 README / 架构文档（`kbDocMd` 自研 Markdown 渲染） |
| 1540–1786 | 问答 | 聊天气泡 + 打字机 + `[n]` 引用 + 来源折叠 + 内嵌子图 |
| 1787–1888 | 检索与文档 | 全文检索结果、文档详情渲染 |
| 1889–2223 | 知识图谱（分区） | 全量分区布局引擎 |
| 2224–2534 | 边世界坐标网格 | v1.5.7：边按空间网格分桶 `Path2D` + Liang-Barsky 视口剔除 |
| 2535–2575 | 力导视图 | Web Worker 后台力导（斥力空间网格 + 边弹簧 + 中心引力） |
| 2576–2655 | 3D 球面视图 | 节点投影到球面 |
| 2656–2917 | 视图切换/裁剪/筛选 | 分区/聚焦子图/力导/3D 切换、度数滑条、分类与关系筛选 |
| 2918–3166 | 图谱治理 | 孤立点关联 / 合并节点 / 手工增删边（需密码解锁） |
| 3167–3274 | 事件绑定与启动 | 各面板事件绑定 + `bootstrap()` |

---

## 5. 知识库子系统（kb.js，主进程）

`kb.js` 是 52poke-kb 的 Node 移植，纯主进程执行（避免大索引阻塞 UI）：

```
请求 → cleanQuestion（问题清洗）
     → normalizeEntity / ndexPick（实体归一、图鉴号路由）
     → search（BM25，本地分词）           ── 命中不足 ──→ extQuery（在线百科兜底）
     → effectByDoc（招式/特性效果段注入）
     → qaSubgraph（命中节点 subgraph）
     → dsFetchOnce（DeepSeek 生成，dsQ/dsPump 并发队列）
     → 返回 {text, refs[], subgraph}
```

关键设计点：

- **分词与 BM25**：`tokenize` 对中英文混排做切分，`search` 实现与 Python 版一致的 BM25 排序；`snippet` 生成摘要。
- **实体归一**：`皮神→皮卡丘`、`mega→超级进化` 等别名映射（`aliases.json`），基于原问题位置不重叠替换，防前缀别名二次误替换。
- **效果段注入**：命中 move/ability 文档时自动把「效果说明」段落并入上下文（最多 2 篇，点名文档优先），解决"列了拥有者却说不出效果"。
- **DeepSeek 并发**：`dsAcquire/dsRelease/dsPump` 用信号量控制并发，密钥来自环境变量 `DEEPSEEK_API_KEY` 或用户数据目录 `kb-config.json`（不入库）。未配密钥时本地命中招式/特性效果段直接以"本地资料摘要"作答（v1.5.2 起不中断）。
- **图谱 IO**：`loadGraphAsync` 优先读取用户数据目录覆盖文件（`global.__KB_DATA_DIR__`），打包后 asar 只读，治理结果写回用户目录持久生效。

---

## 6. 知识图谱渲染管线（性能关键点）

规模：4211 节点 / 88292 边，四视图（分区 / 聚焦子图 / 力导 / 3D）。v1.5.6–v1.5.7 的多轮优化保证交互流畅：

```
布局（分区一次性 / 力导 Web Worker）
   │
   ├─ kgBuildEdgeGrid：布局完成后按 ~40×30 世界坐标网格分桶，
   │   每桶按关系类型缓存 Path2D；跨格长边不重复描边
   │
   ├─ 每帧绘制：
   │   ├─ 总览覆盖比例高 → 全量批处理（6 次 stroke）
   │   └─ 放大（覆盖比例 <0.45）→ 仅 stroke 可视格子（Liang-Barsky 逐格裁剪）
   │
   ├─ 离屏分层：边 + 节点基座 → kgLayerCv（静态层，缓存键含布局代数/过滤版本/视口/头像版本）
   │            选中环/标签/锚定 → kgDrawOverlay（动态覆盖层，每帧仅绘个别节点）
   │
   └─ 失效机制：kgLayoutGen + kgFilterVer + kgImgVer 三维代数，任一变更→网格与静态层重建
```

收益：放大后平移静止即 `drawImage` 复用（~3ms），无陈旧帧；8.8 万边免每帧全量重建路径。

---

## 7. 离线 / PWA 策略

- `manifest.json`：standalone 模式、`lang: zh-CN`、主题色 `#5866e8`。
- `sw.js`（`pokeking-dex-v6`）：**网络优先**——在线取最新并写缓存，离线回退缓存；`install` 预缓存 ASSETS（含 `images/king/*` 23 张天王头像与 5 张地区标志）；仅缓存同源成功响应，跨域备用图不缓存。
- 天王数据随应用内置（`king-data.js`），断网功能完整；在线更新结果落在用户数据目录 `king-cache.json`，指纹比对后覆盖，避免无意义刷新。

---

## 8. 用户数据与持久化

```
开发模式：          项目内 .userdata/（gitignore）
打包便携模式：      exe 同级 data/（程序目录可写时；不可写回退 %APPDATA%\宝可梦天王图鉴）
图谱治理覆盖：      <数据目录>/graph.json（优先于 asar 内 kb/graph.json）
DeepSeek 密钥：     <数据目录>/kb-config.json（不入库）
抓取缓存：          <数据目录>/king-cache.json
图鉴数据：          <数据目录>/pokemon-data.json
```

- **便携**：整个 `data/` 文件夹随 exe 拷贝/换机器数据不丢。
- **迁移**：首启动自动从旧版「宝可梦全图鉴」AppData、上级目录便携 data、系统备份目录导入，避免进度归零。

---

## 9. 构建与打包（package.json + electron-builder）

```
npm run build        → electron-builder --win nsis（prebuild-check → build → postbuild-copy）
产物：
  dist/宝可梦天王图鉴 Setup 1.0.0.exe   NSIS 安装包（可选目录、桌面/开始菜单快捷方式）
  dist/win-unpacked/宝可梦天王图鉴.exe   免安装便携版
```

- `files`：内联 `electron-main.js` / `app.js` / 各数据 js / `kb.js` / `kb/**`（排除 `kb/raw`、`kb/img`）。
- `extraResources`：`kb/raw`、`kb/img` 置于 `resources/`（asar 外），由 `bridgeKbResources` 的 `protocol.handle('file')` 桥接回渲染进程请求。
- 冲突处理：若 `app.asar` 被占用（IDE 沙箱残留句柄）导致 EBUSY，可 `npx electron-builder --win nsis --config.directories.output=dist-new` 换目录输出。

---

## 10. 目录结构与职责

```
PokeKingDex/
├─ index.html            侧边栏 + 各视图骨架（赤红/天王/知识库/文档/工具/攻略）
├─ styles.css            全部样式（296 行顶层 + 内联组件样式）
├─ app.js                渲染进程全部逻辑（单文件 3274 行）
├─ electron-main.js      主进程：窗口/IPC/数据迁移/邀请码抓取/协议桥接
├─ preload.js            contextBridge 安全接口
├─ kb.js                 知识库检索/生成模块（主进程）
├─ sw.js                 Service Worker（PWA 离线）
├─ manifest.json         PWA 清单
├─ package.json          依赖与 electron-builder 配置
├─ pokemon-data.js       初始宝可梦 277（window.POKEMON_DATA）
├─ all-pokemon-data.js   全图鉴 602（window.ALL_POKEMON_DATA）
├─ evolution-data.js     进化链 1–5 代（window.EVOLUTION_CHAINS）
├─ king-data.js          天王数据 5 地区 25 天王（window.KING_DATA / KING_REGIONS）
├─ king-npcs.json        25 位天王元信息
├─ king-img-map.json     天王精灵本地配图映射（222 张）
├─ tools-data.js         TM/技能机 + 重要道具 + 城都 FAQ
├─ guide-fetch.js        五地区攻略帖爬取（主进程，供 kb:fetch-guide）
├─ build-links.js / fetch-gen9.js / fix-trad.js / generate-icons.js / link-isolated.js  数据/资源构建小工具
├─ scripts/              prebuild-check / postbuild-copy / sync-kb / merge-dup-nodes / qa-batch
├─ tools/                build-king-data / import-backup-data / check-kb-dom / _verify-asar
├─ kb/                   aliases.json · graph.json · kb-index.json(52MB) · img_map.json · typechart.json · raw/ · img/
├─ images/               pokemon/ · king/ · area/ · icon.png
├─ docs/                 本文档集（ARCHITECTURE / DEVELOPMENT / DATA-MODEL / 知识图谱引擎 / INDEX）
└─ dist/                 打包产物
```

---

## 11. 关键设计原则小结

1. **一份前端，双形态运行**：渲染层不依赖主进程即可展示内置数据；主进程仅增强（在线更新、知识库问答）。
2. **重活在主进程**：大索引、图谱、LLM 调用、网络抓取全部主进程化，渲染进程只负责交互与绘制。
3. **离线优先兜底**：内置数据完整可用，在线能力为增强而非前提。
4. **安全边界清晰**：contextIsolation + 白名单 API，密钥与用户数据外置于 `data/`，不入库。
5. **渲染性能预算**：图谱 8.8 万边通过空间网格 + 离屏分层 + 三维失效机制维持在交互流畅区间。

---

> 相关文档：[开发指南 DEVELOPMENT.md](./DEVELOPMENT.md) · [数据模型 DATA-MODEL.md](./DATA-MODEL.md) · [知识图谱引擎](./知识图谱引擎.md) · [文档总览 INDEX.md](./INDEX.md)
