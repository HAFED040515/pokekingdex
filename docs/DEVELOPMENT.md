# 宝可梦天王图鉴（PokeKingDex）· 开发指南

> 面向贡献者与二次开发者的实操手册。配合 [架构文档 ARCHITECTURE.md](./ARCHITECTURE.md) 与 [数据模型 DATA-MODEL.md](./DATA-MODEL.md) 阅读。

---

## 1. 环境要求

| 项 | 版本 / 说明 |
| ---- | ---- |
| Node.js | 建议 LTS（Electron 31 内置 Chromium 适配 Node 20+ 工具链） |
| npm | 随 Node 安装 |
| 操作系统 | Windows x64（打包目标；源码层可在 macOS/Linux 开发，GUI 需在桌面终端运行） |
| 网络 | 在线更新 / 知识库问答需联网；DeepSeek 需 API Key |
| 受限环境提示 | TRAE/IDE 沙箱中 Electron 图形程序可能因系统文件访问被拦截而无法启动，请在普通桌面终端运行 |

---

## 2. 安装与运行

```powershell
# 1. 安装依赖（仅 electron + electron-builder）
npm install

# 2a. 浏览器运行（PWA，最快体验，无需主进程能力）
python -m http.server 8000     # 或 npx serve .
#    打开 http://localhost:8000/  （浏览器版无邀请码在线更新、无知识库问答）

# 2b. 桌面开发模式
npm start                       # electron .，开发模式用户数据在 .userdata/
```

开发模式固定开启远程调试端口 `9333`（`app.commandLine.appendSwitch('remote-debugging-port','9333')`），便于用 Chrome DevTools 连调渲染进程。

---

## 3. 打包安装版

```powershell
npm run build
```

流程：`prebuild-check.js`（prebuild）→ `electron-builder --win nsis` → `postbuild-copy.js`（postbuild）。产物：

- `dist/宝可梦天王图鉴 Setup 1.0.0.exe` —— NSIS 安装包（可选安装目录、桌面/开始菜单快捷方式）
- `dist/win-unpacked/宝可梦天王图鉴.exe` —— 免安装便携版

**EBUSY 规避**：若 `app.asar` 被 IDE 沙箱残留句柄占用，换目录输出：

```powershell
npx electron-builder --win nsis --config.directories.output=dist-new
```

确认无进程占用后删除旧 `dist/` 再 `npm run build` 即可恢复默认输出。

---

## 4. npm 脚本一览

| 脚本 | 命令 | 作用 |
| ---- | ---- | ---- |
| `start` | `electron .` | 开发模式启动 |
| `build` | `electron-builder --win nsis` | 打包（自动触发 pre/postbuild） |
| `prebuild` | `node scripts/prebuild-check.js` | 打包前校验（资源完整性/关键文件存在） |
| `postbuild` | `node scripts/postbuild-copy.js` | 打包后拷贝补充资源 |
| `build:king` | `node tools/build-king-data.js` | 由 `python/PokeKING/pokeking_kings.json` 重建 `king-data.js` |
| `sync:kb` | `node scripts/sync-kb.js` | 同步知识库（重建索引/图谱） |
| `sync:kb:fast` | `node scripts/sync-kb.js --skip-rebuild` | 同步知识库（跳过重建，仅拷贝） |
| `merge:graph` | `node scripts/merge-dup-nodes.js` | 图谱去重合并 |
| `test:qa` | `node scripts/qa-batch.js` | 批量 QA 校验（数据/文档一致性） |

---

## 5. 工具脚本说明

### scripts/（构建与同步）
- **prebuild-check.js**：打包前置检查，确保 `index.html` / 关键数据 js / `kb/**` 存在且非空，避免产出残包。
- **postbuild-copy.js**：打包后把未纳入 `files` 的额外资源补拷进 `dist/`。
- **sync-kb.js**：知识库同步主入口——重建 `kb-index.json`（BM25 索引）、`graph.json`（图谱）、`aliases.json` 等；`--skip-rebuild` 仅做文件搬运，用于快速验证。
- **merge-dup-nodes.js**：图谱节点去重（合并同名/同义节点，保证 0 重名）。
- **qa-batch.js**：批量 QA——对图鉴/天王/知识库做一致性校验（如编号连续、策略树闭合、引用有效）。

### tools/（数据构建与运维）
- **build-king-data.js**：解析 `python/PokeKING/pokeking_kings.json` 生成 `king-data.js`（`window.KING_DATA` / `KING_REGIONS`），**请勿手改产物**。
- **import-backup-data.js**：从 `backup/` 导入历史用户数据。
- **check-kb-dom.js**：校验知识库 DOM/文档结构。
- **_verify-asar.js**：验证 asar 打包内容完整性。

### 根目录小工具
- **build-links.js**：构建知识库文档间链接。
- **fetch-gen9.js**：抓取九代宝可梦（全国图鉴 001–649 之外的条目）数据。
- **fix-trad.js**：繁简术语校正。
- **generate-icons.js**：生成应用图标。
- **link-isolated.js**：处理图谱孤立节点关联（治理前置）。
- **guide-fetch.js**：五地区攻略帖爬取（全楼层含评论 + 分页 + 图片本地缓存），由主进程 `kb:fetch-guide` 调用。

---

## 6. 知识库（kb/）同步与配置

知识库数据位于 `kb/`，由 52poke-kb 移植：

```
kb/
├─ aliases.json      别名归一表（皮神→皮卡丘 等）
├─ graph.json        知识图谱（4211 节点 / 88292 边，~4.5MB）
├─ graph.json.gz     图谱 gzip 备份
├─ kb-index.json     BM25 检索索引（~52MB，4505 文档 / 44447 小节）
├─ img_map.json      文档配图映射
├─ typechart.json    属性克制表
├─ raw/              原始 md 文档（extraResources，不进 asar）
└─ img/              文档图片（extraResources，不进 asar）
```

**同步**：

```powershell
npm run sync:kb          # 完整重建索引 + 图谱
npm run sync:kb:fast     # 仅拷贝，跳过重建
```

**图谱治理**：应用内「知识库 → 知识图谱 → 治理」面板可关联孤立点 / 合并节点 / 增删边；治理结果写回用户数据目录 `graph.json`（优先于 asar 内文件），重启生效。

**DeepSeek 密钥（问答）**：

- 桌面版读取 `<数据目录>/kb-config.json`，格式 `{ "deepseek_api_key": "sk-xxxx" }`，由用户自行放置（不入库、不提交）。
- 或设置环境变量 `DEEPSEEK_API_KEY`。
- 未配置密钥时，问答不中断：本地命中招式/特性效果段直接以"本地资料摘要"作答。

---

## 7. 天王数据（king/）重建

`king-data.js` 由外部源 `python/PokeKING/pokeking_kings.json` 生成：

```powershell
npm run build:king
```

- 输出 `window.KING_REGIONS`（5 地区）与 `window.KING_DATA`（25 天王、663 策略）。
- 生成后请勿手改 `king-data.js`；如需调整源，改 `python/PokeKING/pokeking_kings.json` 后重建。
- `king-npcs.json`（25 位元信息）、`king-img-map.json`（222 张精灵配图映射）为补充数据。

**在线更新（运行时）**：桌面版在天王首页输入邀请码 → `绑定`/`更新`，主进程登录 → 绑定 → 25 天王循环抓取，指纹（SHA-256 前 16 位）比对后写 `<数据目录>/king-cache.json`。

---

## 8. 数据持久化与迁移

| 数据 | 位置 | 说明 |
| ---- | ---- | ---- |
| 图鉴进度 | `<数据目录>/pokemon-data.json` | 捕获标记双写持久化 |
| 天王缓存 | `<数据目录>/king-cache.json` | 在线更新结果 |
| 图谱治理 | `<数据目录>/graph.json` | 优先于 asar |
| DeepSeek 密钥 | `<数据目录>/kb-config.json` | 不入库 |

- **开发模式**数据目录：项目内 `.userdata/`。
- **打包便携模式**：`exe 同级目录/data/`（程序目录不可写时回退 `%APPDATA%\宝可梦天王图鉴`）。整个 `data/` 随应用拷贝即可迁移。
- **旧版迁移**：首启动自动从旧版「宝可梦全图鉴」AppData、上级目录便携 data、系统备份目录导入，避免进度归零。

---

## 9. 本地调试要点

- **渲染进程**：`npm start` 后 Chrome 访问 `http://localhost:9333` 用 DevTools 调试（开发模式远程调试端口）。
- **主进程日志**：`electron-main.js` 与 `kb.js` 的 `console` 输出在启动终端可见；抓取进度经 `king:progress` 推送到渲染进程状态区。
- **大索引预热**：`kb.loadKbAsync/loadGraphAsync` 在窗口显示后 600ms 后台执行，首屏不阻塞；预热失败问答降级为无索引/无图谱模式（不崩溃）。
- **PWA 调试**：`python -m http.server` 起服务后用浏览器 DevTools → Application → Service Worker 观察缓存（`pokeking-dex-v6`）。

---

## 10. 常见排错

| 现象 | 原因 | 处理 |
| ---- | ---- | ---- |
| `npm start` 启动即崩 | 沙箱终端拦截系统文件 / GPU | 普通桌面终端运行；已 `disableHardwareAcceleration` |
| 打包 EBUSY（app.asar 占用） | IDE 沙箱残留句柄 | 换 `dist-new` 输出目录，释放句柄后重建 |
| 知识库问答无响应 | 未配密钥 / 网络隔离 | 放 `kb-config.json` 或设环境变量；离线时本地效果段摘要兜底 |
| 浏览器版无在线更新 | PWA 无主进程 | 预期行为，使用桌面版 |
| 图谱出现幽灵边 | 网格/静态层未失效 | 点「重新布局/重置」触发三维代数失效重建 |
| 天王头像缺失 | `images/king/*` 未随包 | 检查 `files` 是否含 `images/**` |

---

## 11. 提交与发布约定（参考 RELEASE-NOTES.md）

- 版本号统一管理于 `package.json`（`version`）与 `RELEASE-NOTES.md`。
- 数据/索引变更需同步跑 `qa-batch` 与 `sync:kb`，并在 `RELEASE-NOTES.md` 记录规模指标（节点/边/文档数）。
- 打包前 `prebuild-check` 必过；发布后验证：图谱统计 4211 节点 / 88292 边、离线可浏览、进度与数据随 `data/` 迁移不丢。

---

> 相关文档：[架构文档 ARCHITECTURE.md](./ARCHITECTURE.md) · [数据模型 DATA-MODEL.md](./DATA-MODEL.md) · [文档总览 INDEX.md](./INDEX.md)
