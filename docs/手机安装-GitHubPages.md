# 把 PokeKingDex 装到手机（GitHub Pages 方式）

> **适合谁**：想长期用、以后改了内容「推一下」就自动更新到手机的人。
> **前提**：你的项目本身已经是 PWA（有 `manifest.json` 和 `sw.js` 离线缓存），而且已经配好了自动部署文件 `.github/workflows/deploy.yml`。

## 大白话原理（先看这个，不懵）
- **GitHub** = 一个「网上的代码仓库」（类似百度网盘，但专门放代码）。
- **GitHub Pages** = GitHub 白送的「免费网页托管」：你把项目传上去，它就给你一个 `https://` 开头的网址。手机浏览器打开后「添加到主屏幕」，这个网址就变成一个能**离线用**的 App。
- **`deploy.yml`** = 一个「自动打包员」：每次你 `git push` 到 `main` 分支，它自动把项目发布成网页，不用你手动上传。

一句话：**GitHub 存代码 → GitHub Pages 把代码变成手机可装的网址 → 你手机添加主屏幕。**

## 第 0 步：已经帮你做好的（你不用动）
- ✅ `.github/workflows/deploy.yml` 已创建（自动部署配置）
- ✅ `package.json` 里加了 `deploy:prep` 命令（部署前本地生成最新数据）
- ✅ 文档与部署配置已提交成一个本地 commit
- 你只需做下面「建仓库 → 推送 → 开 Pages」三件事。

## 第 1 步：在 GitHub 建一个空仓库（网页上点）
1. 打开 https://github.com 并登录（没账号就免费注册一个）。
2. 右上角 `+` → **New repository**。
3. 仓库名随便起，比如 `pokekingdex`。
4. **重要**：**不要**勾选 "Add a README file" / License（保持空仓库，否则首次 push 会冲突）。
5. 选 **Public**（手机才能访间，Private 默认访间不到）。
6. 点 **Create repository**。
7. 建好后页面会显示一行网址，类似：
   `https://github.com/你的用户名/pokekingdex.git`
   把它**复制**下来，下一步要用。

## 第 2 步：在本机把项目推到 GitHub（在你电脑终端执行）
打开项目所在文件夹的终端（进入 `PokeKingDex` 目录），依次执行：

```bash
# 把 GitHub 仓库记到本地（把网址换成你第1步复制的）
git remote add github https://github.com/你的用户名/pokekingdex.git

# 推送（第一次会让你登录 GitHub，按提示输入）
git push -u github main
```

> **登录说明**：GitHub 现在不让用账号密码直推，要用 **Personal Access Token**。
> 生成方法：GitHub 网页 → 右上角头像 → Settings → Developer settings →
> Personal access tokens → Tokens (classic) → Generate new token，勾选 `repo` 权限，
> 生成后**复制**那串字符，push 时「密码」处粘贴它（屏幕上不显示字符是正常的）。

## 第 3 步：开启 GitHub Pages（网页上点）
1. 回到你的 GitHub 仓库页面。
2. 顶部选 **Settings** → 左侧 **Pages**。
3. **Source（来源）** 选 **GitHub Actions**（因为我们用了 `deploy.yml` 自动发布）。
4. 回到仓库顶部 **Actions** 标签，能看到一个 "Deploy to GitHub Pages" 任务在跑，等它变绿（通常 1–3 分钟）。
5. 跑完后，Pages 页面会显示一个网址：
   `https://你的用户名.github.io/pokekingdex`
   **这就是你 app 的手机网址！**

## 第 4 步：装到手机
用手机浏览器打开上面那个 `https://` 网址：
- **安卓**：点右上角 `⋮` → 「安装应用」/「添加到主屏幕」。
- **iPhone**：点底部「分享」按钮 → 「添加到主屏幕」。
主屏出现图标，点开就是全屏 App，离线也能用（`sw.js` 已缓存）。

## 以后改了内容怎么更新
1. 本机改完代码/数据后，先重新生成数据：
   ```bash
   npm run deploy:prep
   ```
2. 提交并推送：
   ```bash
   git add -A
   git commit -m "更新内容"
   git push github main
   ```
3. Actions 自动重新部署，手机刷新一下就是新版本。

## 注意事项（踩坑预警）
- ⚠️ 你电脑上原来连的是 **Gitee（码云）** 仓库（`pokekingdex` remote），和 GitHub 是**两个独立仓库**，互不影响。想用国内更快的 Gitee Pages 也行，流程类似。
- ⚠️ 手机端「文档」菜单用不了（它靠 Electron 读电脑本地文件），会显示降级提示；图鉴 / 天王对策 / 知识库 / 工具都正常。
- ⚠️ **iPhone 安装后的图标**可能不准：`manifest.json` 只配了 1 个 256 图标，iPhone 不读它。如需修复，可让助手给 `index.html` 加一行 `apple-touch-icon`、给 `manifest.json` 补多尺寸图标。
- ⚠️ 仓库建议保持 **Public**，否则手机访问不到。
- ⚠️ 仓库体积别太大（GitHub Pages 软上限约 1GB）；图片等已被 `.gitignore` 合理处理，正常图鉴体量没问题。
