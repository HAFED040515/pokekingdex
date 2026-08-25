# PokeKingDex 文档总览（Documentation Hub）

> 宝可梦天王图鉴（PokeKingDex）项目文档导航。版本基线：v1.5.7。
> 仓库：https://gitee.com/HAFEDD/poke-king-dex ｜ 技术栈：Electron 31 + 原生 HTML/CSS/JS + Service Worker（PWA）

---

## 0. 这个产品是什么

宝可梦**图鉴查询 + 天王应对策略**工具，同一套前端可运行为：

- **桌面应用**（Electron）：支持邀请码在线更新、知识库问答（DeepSeek）。
- **网页**（PWA）：Service Worker 离线缓存，内置数据完整可用（无在线更新/问答）。

四大功能域：赤红图鉴（277 初始 + 602 全图鉴）、天王对策（5 地区 25 天王 663 策略）、知识库（问答/检索/图谱）、工具与五地区攻略。

---

## 1. 文档地图

| 文档 | 读者 | 内容 |
| ---- | ---- | ---- |
| [README.md](../README.md)（项目根） | 所有用户 | 功能特性、运行方式、界面交互、发布说明索引 |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | 开发者/架构师 | 技术栈、进程模型、IPC 契约、模块划分、知识库子系统、图谱渲染管线、离线/PWA、持久化、构建打包、目录结构 |
| [DEVELOPMENT.md](./DEVELOPMENT.md) | 贡献者 | 环境、安装运行、打包、npm 脚本、工具脚本、知识库同步、天王数据重建、调试、排错 |
| [DATA-MODEL.md](./DATA-MODEL.md) | 数据维护者 | 各数据文件字段结构、生成方式、图谱/索引模型、图片资源、数据血缘 |
| [知识图谱引擎.md](./知识图谱引擎.md) | 图形/性能开发者 | 知识图谱渲染引擎专项说明（分区/力导/3D/视口剔除/离屏分层） |
| [../RELEASE-NOTES.md](../RELEASE-NOTES.md)（项目根） | 发布负责人 | 各版本变更、性能优化、规模指标、升级与测试建议 |

---

## 2. 推荐阅读路径

- **我想快速上手用**：README.md →（桌面）`npm start` /（网页）`python -m http.server`。
- **我要二次开发 UI**：ARCHITECTURE.md §3–§4（IPC 与渲染模块）→ DEVELOPMENT.md §2–§9。
- **我要维护数据/图谱**：DATA-MODEL.md → DEVELOPMENT.md §6–§7（sync:kb / build:king）。
- **我要优化图谱渲染**：知识图谱引擎.md + ARCHITECTURE.md §6。
- **我要打包发布**：DEVELOPMENT.md §3、§11 + RELEASE-NOTES.md。

---

## 3. 关键事实速查

- 形态：Electron 31.7.7（x64 NSIS）/ PWA；`contextIsolation: true`、`nodeIntegration: false`。
- 主进程文件：`electron-main.js`（674 行）、`kb.js`（888 行）；渲染进程：`app.js`（3274 行单文件）。
- 安全桥接：`preload.js` 暴露 `dexAPI` / `kingAPI` / `kbAPI` / `docAPI`。
- 数据规模：图鉴 277 + 602；天王 5 地区 / 25 人 / 663 策略；知识库 4505 文档 / 44447 小节；图谱 4211 节点 / 88292 边。
- 离线：Service Worker `pokeking-dex-v6` 网络优先 + 内置数据兜底。
- 密钥：DeepSeek 经 `<数据目录>/kb-config.json` 或环境变量 `DEEPSEEK_API_KEY`，不入库。

---

## 4. 文档维护约定

- 架构/开发/数据三类文档与本总览同位于 `docs/`；README 与 RELEASE-NOTES 居于项目根。
- 数据或索引变更后，同步更新 DATA-MODEL.md 的规模数字与 DEVELOPMENT.md 的同步步骤。
- 新增项目文档时：在 `docs/` 落文件 → 在此 INDEX.md 登记 →（如需应用内可见）在 `index.html` 侧边栏 `#docsSubmenu` 与 `#docsView` 增加 `data-doctab` 标签，并在 `app.js`（`docsMarkdown`、`switchDocTab`）与 `electron-main.js`（`app:read-doc` 映射）接入。

---

> 入口：[项目说明 README](../README.md) · [架构文档](./ARCHITECTURE.md) · [开发指南](./DEVELOPMENT.md) · [数据模型](./DATA-MODEL.md) · [知识图谱引擎](./知识图谱引擎.md)
