# 浏览器版构建、GitHub Pages 部署与回滚

> **2026-12-30 ResumeForge Lite**：Pages 工作流在构建浏览器版前运行 `python3 scripts/update_browser_lite_parity.py --check`，桌面源码改动未同步更新 `docs/browser-lite-parity.json` 指纹、缺少 Lite 实现或测试、或路由登记不一致会阻止部署。浏览器构建产物包含 `public/fonts/NotoSansSC-Regular.ttf`（静态 10.6 MB，OFL，单份 PDF 子集嵌入）与 `public/ocr/`（Tesseract 中文/英文语言包与核心 WASM 约 15 MB，按需加载不进入首屏预缓存）；Service Worker 只缓存静态应用外壳，不缓存用户数据、备份或 API 请求。线上地址保持 <https://magicapple123.github.io/ResumeForge/>。
>
> 面向维护者：浏览器版是一个**纯静态 PWA**，由 GitHub Actions 构建并发布到 GitHub Pages；没有服务器、没有云数据库、没有运行时密钥。数据只存在访问者自己的浏览器里（见 [使用指南与数据风险](browser-edition.md)）。
>
> 本文按 2026-12-28 落盘的 `.github/workflows/pages.yml`、`frontend/package.json` 的 `build:browser` 脚本与 `vite.config.ts` 的 `browserEditionPlugin` 校准；**最终以仓库里的实际文件为准**。工作流、构建脚本、PWA 更新保护与桌面往返均已落盘并实跑。**2026-12-29 界面融合返工（起点 commit `f5d9687d`）未改工作流、构建脚本、依赖与站点 origin**，仅改 UI/布局/共享组件与主题；上一版部署 run 52338184891/52345077654 是历史记录，本轮部署与线上实测见 §10 与最终交付报告。

相关文档：[浏览器版架构](browser-architecture.md) · [功能矩阵](browser-feature-matrix.md) · [数据兼容与迁移](browser-data-migration.md) · [使用指南与数据风险](browser-edition.md) · [AI 协作](browser-ai.md)

## 1. 部署形态与边界

- 产物目录：`frontend/dist-browser/`（独立构建口味；`vite build --mode browser` 或 `VITE_BROWSER_MODE=1`，base 固定 `/ResumeForge/`；`pnpm run build:browser` 会先跑 `tsc --noEmit`）。
- 目标发布地址：`https://<owner>.github.io/ResumeForge/`（本仓库为 `https://magicapple123.github.io/ResumeForge/`）；线上地址保持不变。上一版（初版 UI）于 2026-12-29 首次部署成功（run 52338184891 / 52345077654，历史记录）；本轮界面返工的部署 run 为见最终交付报告（`pages-live/pages-live-report.json`），线上版本 `browser/browser-version.json`（部署后 commit 为本次 main HEAD），线上实测 `pages-live/pages-live-report.json` 与最终交付报告（部署后实测），见 §10。
- 运行环境：仅静态文件 + Service Worker。**没有** FastAPI、数据库、对象存储或边缘函数；不依赖任何运行时密钥。用户数据只在各自浏览器的 IndexedDB 中，部署/回滚不会上传、修改或删除任何用户数据。
- 关键产物：
  - `index.html`：SPA 入口；
  - `404.html`：`index.html` 的副本，用于 GitHub Pages 子路径深链回退（见 `5`）；
  - `assets/*`：带哈希的 JS/CSS 与 SQLite WASM 等静态资源；
  - `browser/browser-version.json`：构建时生成的版本/差异 metadata；
  - `version.json`：构建口味/版本标记（`{"version":"<browserVersion>","flavor":"browser"}`，由浏览器构建插件写入，用于区分桌面/演示/浏览器产物）；
  - `browser/manifest.webmanifest`、`browser/icons/*`、`browser/empty-v7.db`：PWA manifest、图标与空工作区种子；
  - `sw.js`：版本化 Service Worker（作用域 `/ResumeForge/`）。
- 构建产物中不得出现密钥、真实用户数据、`.env` 或本机路径。Pages 工作流只使用 `GITHUB_TOKEN`（只读 `contents` + Pages 部署权限），不需要添加任何仓库 Secret。
- 仓库里的 `frontend/public/browser/browser-version.json` 是构建/本地开发用的生成物；线上以 `dist-browser/browser/browser-version.json` 为准。每次构建都会重新生成，不要手工编辑它充当发布版本。

## 2. 触发方式与输入

工作流：`.github/workflows/pages.yml`（名称 **Pages (Browser Preview)**；2026-12-28 落盘，以下按实际文件校准；上一版首次运行 52338184891 于 2026-12-29 成功；本轮未改工作流）。

| 触发 | 行为 | 代码来源 |
| --- | --- | --- |
| `push` 到 `main` | 校验 → 构建桌面版与浏览器版 → 发布到 Pages | 本次 push 的 `main` HEAD |
| `release.published` | 重新构建/发布：刷新 `latestDesktopRelease` 与“相对最新 Release”的差异摘要；**不部署 Release tag** | 始终 checkout `main` 当前 HEAD |
| `workflow_dispatch` | 手动重建并发布；可选 `reason` 写入运行摘要 | `main` 当前 HEAD |

**`release.published` 的重点**：桌面版发布新 Release 后，需要让浏览器版的“最新桌面正式发行版 / 相对 Release 的改动摘要”刷新。工作流监听 GitHub Release 的 `published` 事件，读取最新正式 Release 标签（见 `4`），但**代码永远取 `main`**，不会把浏览器版切到 Release tag。这样发布说明与浏览器构建来自同一份主线代码；若发布 tag 与 `main` 不一致，浏览器版仍代表 `main`。

**`workflow_dispatch` 输入**（仅一个，可选）：

| 输入 | 必填 | 默认 | 含义 |
| --- | --- | --- | --- |
| `reason` | 否 | 空 | 手动触发/重跑的原因说明，写入 GitHub Actions 运行摘要（`GITHUB_STEP_SUMMARY`），方便审计；**不影响构建内容，也不绕过任何校验** |

- 手动触发不会提供任意分支/标签输入；要发布旧代码请按 `7` 回滚（revert 到 `main` 或重跑旧运行），不要通过手工输入 ref 部署未经 `main` 校验的代码。
- `PR`、普通分支 push、tag push 不触发 Pages 部署；预览走本地构建（`6`）。
- 触发后若同一时间已有部署在跑：见 `3` 的并发策略。

示例（GitHub CLI；首次使用需先 `gh auth login`）：

~~~powershell
gh workflow run pages.yml -f reason="refresh latest release metadata"
gh run list --workflow pages.yml
~~~

## 3. 权限、并发与环境

实际工作流配置：

~~~yaml
permissions:            # workflow 级
  contents: read

concurrency:
  group: pages
  cancel-in-progress: false

jobs:
  build:
    permissions:
      contents: read
      pages: write      # configure-pages reads the Pages site metadata
  deploy:
    needs: build
    permissions:
      pages: write
      id-token: write
    environment:
      name: github-pages
~~~

- **权限最小化**：workflow 级只有 `contents: read`；build job 仅有 `contents: read` + `pages: write`（`actions/configure-pages` 需要读取 Pages 站点元数据，不授予 `id-token: write`）；带 OIDC 的 `id-token: write` 与发布所需的 `pages: write` **只授予 deploy job**。build job 不能写仓库；没有 `packages`、`issues`、`pull-requests` 等权限，也不注入模型/邮件/账号密钥。只需要 `github.token`（workflow 内建令牌）读取 Release API 与 Pages 元数据，无需额外 Secrets。
- **并发**：组名固定 `pages`，`cancel-in-progress: false`。同一时间只允许一个 Pages 部署；新的运行排队等待，**不会取消正在进行的部署**，避免把线上产物留在半发布状态。不要为了“让新提交先上”手动取消正在 deploy 的运行；等它结束或按 §7 重跑。
- **环境**：deploy job 绑定 GitHub Pages 环境 `github-pages`，由 `actions/deploy-pages` 发布；environment URL 取部署步骤输出的 `page_url`。若仓库为该环境配置了保护规则，需保证 `main` 可部署。
- 官方 Actions（实际工作流已锁 SHA）：`actions/checkout@v7.0.1`、`actions/configure-pages@v5`、`actions/upload-pages-artifact@v3`（`path: frontend/dist-browser`）、`actions/deploy-pages@v4`；Node 22、pnpm 12.21.0；build job `timeout-minutes: 40`。部署 job 依赖构建 job 成功。
- Pages 仓库设置必须是 **Settings → Pages → Build and deployment → Source: GitHub Actions**，而不是从分支直接发布（后者不会用我们的构建产物，也不会生成 `404.html` / `sw.js` / 版本 metadata）。
- 静态站点没有跨域/回源配置需求；同源范围仅 `/ResumeForge/`。Service Worker 也只控制该作用域。

## 4. 构建步骤与版本 metadata

### 4.1 实际步骤（构建 job）

1. `actions/checkout`：显式 `ref: main`、`fetch-depth: 0`（三个触发都取 `main`，便于读取 tag 与 `git log <release>..HEAD`）。
2. 安装 pnpm `12.21.0` 与 Node `22`（满足 `engines.node >=20.19.0`），启用 pnpm 锁文件缓存。
3. `pnpm install --frozen-lockfile`（在 `frontend/`；锁文件不一致直接失败，不重新解析依赖）。
4. 校验：`pnpm run test`（全量前端 Vitest）、`pnpm run format:check`、`pnpm run lint`、`pnpm run typecheck`；任一失败即不部署。
5. 构建桌面版：`pnpm run build`（保留桌面构建回归）。
6. 解析最新桌面正式 Release（独立 step，输出 `steps.release.outputs.tag`）：
   - 用 `gh api repos/${{ github.repository }}/releases/latest --jq .tag_name`（只读；`GH_TOKEN` 用 `github.token`，失败时 `|| true` 不阻断）；
   - 若为空，回退 `git tag --list 'v*' --sort=-v:refname | head -n 1`；
   - 把结果写入环境变量 `BROWSER_LATEST_DESKTOP_RELEASE` 传给浏览器构建；**不因 Release 查询失败而阻断构建**（但会少 metadata 或在回退标签不理想时显示相应版本）；
   - 注意：workflow 的 git tag 回退按版本号降序取首个 `v*` 标签，**不过滤预发布**；`releases/latest` 本身不含预发布。若仓库同时存在预发布 tag 且 GH API 失败，可能把预发布当“最新”；需要严格稳定版时应修正 workflow 的 tag 过滤（见 §10 校准项）。脚本自身在无 env 覆盖时会区分稳定/预发布（`frontend/scripts/build-browser-version.mjs` `selectLatestReleaseTag`）。
7. 构建浏览器版：`pnpm run build:browser`（`tsc --noEmit && vite build --mode browser`；输出 `frontend/dist-browser/`，base 固定 `/ResumeForge/`；等价环境变量 `VITE_BROWSER_MODE=1`）。
   - 入口隔离：Vite 插件在浏览器构建时把 `index.html` 的入口从 `/src/main.tsx` 改为 `/src/browser/main.tsx`，桌面入口不再含浏览器分支；浏览器构建只产出自己的 chunk。
   - Vite 插件 `browserEditionPlugin` 在构建收尾阶段生成静态 `browser/browser-version.json`（调用 `build-browser-version.mjs`）、版本化 `sw.js`（调用 `build-browser-sw.mjs`）、`version.json` 口味标记（`{"version":"<browserVersion>","flavor":"browser"}`），并在 `index.html` 注入 manifest/theme-color/apple-touch-icon；
   - 复制 `index.html` → `404.html`，支持子路径深链回退；
   - 日志打印 `[browser-build] version=… commit=… release=… sw=… precache=…`；
   - Service Worker 只 precache 同源静态 app shell（HTML、JS、CSS、WASM、图标、manifest、版本 JSON、空库种子，以及产物中允许的静态字体/资源），不缓存 `/api`、个人数据、备份包、AI 响应或第三方资源。
8. **产物校验（workflow 实际步骤）**：检查 `dist-browser/index.html`、`404.html`、`sw.js`、`browser/browser-version.json`、`browser/manifest.webmanifest` 存在；检查 `index.html` 含 `/ResumeForge/browser/manifest.webmanifest`；检查 `sw.js` 含 `/ResumeForge/`、含 `assets/*.js` 预缓存、**不含 `resume_forge.db`**；检查 `browser-version.json` 的 `flavor==='browser'`、有 `browserVersion` 与 `commit`，并打印 `browser build … desktop …`。
9. `actions/configure-pages` → `actions/upload-pages-artifact`（`path: frontend/dist-browser`）→ 写入运行摘要（触发事件、构建 commit、桌面 Release、browserVersion、`workflow_dispatch` 的 `reason`）。
10. 独立 deploy job：`environment: github-pages`，`actions/deploy-pages` 发布并输出 `page_url`。
> **工作流未启用浏览器 E2E**：`pages.yml` 只跑 `pnpm run test`（全量前端 Vitest）、格式/lint/typecheck、桌面构建、浏览器构建与产物静态校验，**不运行** Playwright E2E，也不跑后端测试。`frontend/tests/browser/` 现有 10 个 spec（原有 7 个 + 本轮新增 `scrolling.spec.ts`、`navigation-shell.spec.ts`、`home-shared.spec.ts`），由本地 `pnpm run test:browser` 或定向命令实跑（见 §6）；本轮未改 `pages.yml`，E2E 仍不在 CI 中。

> 校验门禁不得为了让发布通过而跳过或放宽（尤其 `--frozen-lockfile`、`format:check`、`lint`、`typecheck` 与测试）。构建只读仓库，不读写用户数据，不调用外部模型或邮件服务。

### 4.2 版本 metadata 生成规则

产物：`dist-browser/browser/browser-version.json`（源脚本：`frontend/scripts/build-browser-version.mjs`；默认写 `frontend/public/browser/browser-version.json`，可用 `--out` 指定）。字段（`BrowserVersionInfo`）：

| 字段 | 生成规则 |
| --- | --- |
| `schemaVersion` | 固定 `1` |
| `flavor` | 固定 `browser` |
| `browserPreviewLabel` | `Browser Preview`（界面另有本地化“浏览器预览版”标签） |
| `appVersion` | `frontend/package.json` 的 `version`（当前 2.6.6） |
| `browserVersion` | `<appVersion>-browser.<UTC YYYYMMDD>.<shortCommit>`（无 git 时为 `nogit`） |
| `commit` / `commitFull` | 构建提交的短/完整 SHA；git 不可用时留空/回退 |
| `builtAt` | 本次构建时间（ISO UTC；本地可用 `--now` 固定） |
| `latestDesktopRelease` | 最新桌面**正式** Release 标签（规范化成 `vX.Y.Z`）；来源优先级：`--latest-release` / `BROWSER_LATEST_DESKTOP_RELEASE` → `gh api .../releases/latest` → 本地 git 标签；无则空串并在构建日志告警 |
| `desktopReleaseUrl` | `https://github.com/magicapple123/ResumeForge/releases`（固定仓库地址） |
| `minDataFormat` | `7`（当前备份格式上限/最低兼容数据格式，随契约更新） |
| `minDesktopVersion` | `2.6.6`（当前最低兼容桌面版） |
| `summary.source` | `changelog` / `git` / `changelog+git` / `none` |
| `summary.items` | 展示用合并摘要：先 `unreleasedItems`，再 `commitSubjects`，去除近似重复 |
| `summary.unreleasedItems` | 从 `CHANGELOG.md` 的 `## Unreleased` 中取 `Added` / `Fixed` / `Changed` 顶层 bullet；取加粗标题/首句，去 Markdown/日期尾注，截断 120 字符 |
| `summary.commitSubjects` | `git log <latestRelease>..HEAD`（从 Release 到当前 `main`）的非 merge、非 `chore(release)` 提交；去 Conventional Commits 前缀；去重 |
| `generatedAt` | 与 `builtAt` 相同的构建时间 |

- `CHANGELOG.md` 缺失、无 Unreleased、无 tag、无 git、`gh` 失败都**优雅降级**：对应字段为空/空数组，`source` 为 `none` 或仅 `git`，不抛错、不伪造内容。界面在 `items` 为空时显示“暂无已整理差异”（`browserPwa.summary.empty`）。
- **为什么 release.published 要重建**：桌面发版后，`latestDesktopRelease` 与 `git log <release>..HEAD` 的起点都会变化；重建让浏览器版 drawer 显示最新发行版与相对差异。重建仍用 `main` 当前 HEAD，不切换 tag。
- **轮转到正式版后**：先前 `Unreleased` 的条目可能被搬进发布版本段落；摘要自动改为相对新 Release 的 `git log`，不会把发布前旧内容当成“相对 Release 的改动”。
- 本地离线/无 GitHub CLI 时可传 `--skip-gh-api`、`--latest-release v2.6.6`、`--now <ISO>`；这些选项只用于本地构建与测试，线上由 workflow 注入 `BROWSER_LATEST_DESKTOP_RELEASE`。
- 版本 metadata 是**公开信息**（commit、构建时间、Release 链接与整理后的变更摘要），不包含用户数据或密钥；不要往里加入内部主机名、私有 Issue 或未公开的敏感细节——它以静态文件形式公开。

### 4.3 版本展示与更新链路

- Service Worker 注册（`core/pwa.ts`）：只接受同源、位于固定作用域 `/ResumeForge/` 内的 `./sw.js`（或等价脚本 URL），并设置 `updateViaCache: "none"`；非 http(s) 或作用域外直接标记 `pwa.unsupported` 不注册。缓存名包含 `browserVersion` 与 `commit`（`resumeforge-browser-shell-<version>-<commit>`）；新构建部署后浏览器会发现新 `sw.js`，安装完成停在 waiting，**不自动 skipWaiting**。
- 应用页头显示预览版版本徽标、抽屉显示版本；检测到 waiting worker 后由 `features/pwa/UpdatePrompt` 显示「新版本已就绪」（按钮「立即更新」「稍后」「版本详情」；顶部「稍后」仅本次会话隐藏提示，抽屉内「稍后」关闭抽屉），版本抽屉显示“发现新版本，可立即更新”。**当前接线**：`BrowserShell` 把 `hasUnsavedChanges={dirty || saving || error}` 传给 `UpdatePrompt`/`VersionDrawer`，**没有传 `saveBeforeUpdate` 回调**；因此有未保存修改/保存中/保存失败时点击「立即更新」只会显示“有未保存的修改，请先保存后再更新”，不发送 `SKIP_WAITING`、不刷新；等自动保存完成（dirty 清除且状态 saved）后再点才会发送并重载。`applyBrowserUpdateSafely({ pwa, hasUnsavedChanges, saveBeforeUpdate })` 已导出，未来 shell 有显式保存入口时可传入回调（resolve true 才继续）。确认干净后发送 `SKIP_WAITING`，等新 worker 接管（`controllerchange`/`activated`，默认超时 10 秒）后刷新；超时/无 waiting worker 走 `pwa.activateTimeout` / `pwa.noWaitingWorker` 错误码并显示“更新切换失败，请刷新页面后重试”。新 worker activate 时清理旧 `resumeforge-browser-shell-*` 缓存、`clients.claim()` 并广播 `SW_ACTIVATED`。该更新保护已由独立脚本 `runtime/browser-update-safety.mjs` 在真实 Chromium 实测（上一版，本轮未改），报告见 `runtime/browser-verification-20261228-2320/update-safety-report.json`（见 §6）。
- 版本 metadata 由 `core/version.ts` 以 `cache: "no-store"`、`Accept: application/json` 拉取 `${base}browser/browser-version.json`（`browserVersionJsonUrl`）；校验 `schemaVersion===1`、`flavor==="browser"`、`browserVersion` 与 `summary.source` 后采用；`desktopReleaseUrl` 只接受 `https://`（否则回落到固定 Release 地址）。网络/HTTP/JSON/校验失败时回退为 `summary.source="unavailable"` 的空信息，不抛错；版本抽屉据此显示“版本信息加载失败，请重试”与重试入口（不会把失败伪装成正常版本）。Service Worker 把版本 JSON 纳入 precache 后，离线时可用缓存值；更新后的值随新 SW 一起切换。
- 版本抽屉（`features/pwa/VersionDrawer.tsx`，标题「版本与更新」）分区显示：当前浏览器构建（浏览器构建版本/应用版本/提交/构建时间）、最新桌面发行版（最新发行版、前往桌面版发布页）、主要差异摘要（空时「暂无已整理差异」）、兼容范围（最低数据格式/最低兼容桌面版）、更新与安装（状态、检查更新、安装到桌面、立即更新/稍后、重试）。更新提示「新版本已就绪」与“有未保存的修改，请先保存后再更新”等提示见 §4.3；`release.published` 只影响 metadata，不改变已部署的 JS 行为，除非 `push main` 同时带入了代码改动。

## 5. 子路径部署与深链 404

### 5.1 为什么需要 `404.html`

GitHub Pages 是静态托管，没有服务器 rewrite。React Router 的 `/jobs`、`/ai`、`/search` 等路径并不是磁盘上的文件；用户直接访问或刷新 `/ResumeForge/ai`、`/ResumeForge/resumes/external` 时，Pages 找不到对应文件，会返回站点根的 `404.html`（HTTP 404）。构建时把 **`index.html` 原样复制为 `404.html`**，Pages 就会返回 SPA 外壳；浏览器加载 JS 后，React Router 按当前 URL 渲染对应页面（裁剪路径渲染说明页，未知路径回首页）。

要求：

- `404.html` 必须是**构建后的** `index.html` 副本（与 `index.html` 内容一致），使用 base `/ResumeForge/` 的绝对资源路径；不能手工放一个没有脚本入口的静态说明页。
- `404.html` 不应进 Service Worker 预缓存（它只是导航回退资源；SW 的导航 network-first 回退用缓存的 `index.html`）。构建脚本已将 `404.html` 排除在 precache 之外。
- 不要修改 GitHub Pages 的“404 页面”设置指向别处；该文件必须在产物根目录，随 artifact 一起上传。
- 服务端状态码仍是 404（GitHub Pages 限制）；对 SPA 来说页面能正常加载与路由即可，不承诺搜索引擎友好的 200 语义。

### 5.2 base 与子路径约束

- `vite.config` 的浏览器构建 base 固定 `/ResumeForge/`；manifest 的 `id` / `start_url` / `scope`、图标路径、Service Worker 注册作用域与导航回退都基于该 base。
- **仓库名/部署路径必须与 base 匹配**：如果 fork 后仓库名不是 `ResumeForge`、使用自定义域名，或部署到用户主页根路径，必须同步修改 Vite base、manifest 路径与 SW base/scope，以及工作流里的 base 参数；否则会出现资源 404 或 SW 作用域错误。首发的发布目标是本仓库的 `/ResumeForge/`，不宣称支持任意子路径/自定义域。
- 应用内链用 React Router `Link` / `navigate`；`UnavailablePage` 的替代入口与返回首页按钮也通过 `useNavigate()` 走 React Router（router basename 已由 `import.meta.env.BASE_URL` 提供 `/ResumeForge/`），不硬编码域名根，也不再用 `window.location.assign`。桌面版下载按钮使用版本 metadata 的 `desktopReleaseUrl`（只接受 https，缺失时回落 releases 页面）。
- 查询参数深链（`/jobs?favorite=1`、`/jobs?view=trash`、`/search?q=...`、`/ai?workflow=...&jobId=...&resumeId=...`）由客户端读取；`/favorites`、`/trash` 由 React Router 重定向到筛选视图，直接打开也会先经 `404.html` 外壳再重定向。

### 5.3 深链验收（本地与上一版真实 Pages 均已实测）

本地 `vite preview --mode browser` 等价环境已由 E2E 验证深链硬刷新与未知路径回首页（`smoke.spec.ts` 的 `deep links survive a hard reload and unknown paths fall back to home`，见 §6）。**上一版首次部署后已在真实 Pages 复核**（详见 §10；本轮线上复核以 `pages-live/pages-live-report.json` 与最终交付报告（部署后实测） 为准）：`/ResumeForge/` 与 `404.html` 返回 200；直接访问 `/ResumeForge/jobs`、`/ResumeForge/apply` 时服务端返回 404 状态并下发 `404.html` 外壳（含 `#root`、标题 ResumeForge），应用正常渲染对应页面；SW 控制 scope 为 `/ResumeForge/`，离线重载可回退缓存外壳。以下步骤保留为后续变更后的回归清单：

1. 直接打开 `/ResumeForge/`、`/ResumeForge/ai`、`/ResumeForge/jobs?view=trash`、`/ResumeForge/resumes/external`、`/ResumeForge/claims/drill`、一个不存在的路径（如 `/ResumeForge/not-found`）。
2. 对每个地址**刷新页面**（不是只点站内链接），确认仍渲染对应页面/说明页/首页，不出现 GitHub 默认 404、空白页或资源 404。本轮还需确认 21 项导航与 9 个“仅桌面版”标签、说明页六段内容、主题持久化、滚动与移动抽屉。
3. 打开 DevTools → Network：JS/CSS/WASM 从 `/ResumeForge/assets/` 加载成功；`/ResumeForge/browser/empty-v7.db`、`/ResumeForge/browser/browser-version.json`、`/ResumeForge/sw.js` 请求成功；`404.html` 本身内容与 `index.html` 一致。
4. 卸载/更新 Service Worker 后仍可深链重开；离线时已缓存的外壳能回退到 `index.html`。发现旧版本残留先按 `8` 排查，不要先让用户清数据。

## 6. 本地构建、预览与验证

以下命令在 `frontend/` 执行；`dev:browser`、`build:browser`、`preview:browser`、`test:browser` 已在 `package.json` 落盘，浏览器构建与预览集成均已生效：

~~~powershell
cd frontend
pnpm install --frozen-lockfile

# 1) 静态校验与单元测试
pnpm run typecheck
pnpm run lint
pnpm run format:check
pnpm exec vitest run src/browser
node --test scripts/build-browser-version.test.mjs scripts/build-browser-sw.test.mjs

# 2) 构建浏览器版（输出 dist-browser/，base /ResumeForge/）
#    如需离线固定版本 metadata：
$env:BROWSER_SKIP_GH_API = "1"
$env:BROWSER_LATEST_DESKTOP_RELEASE = "v2.6.6"
pnpm run build:browser

# 3) 检查关键产物
Test-Path dist-browser/index.html, dist-browser/404.html, dist-browser/sw.js, dist-browser/version.json
Test-Path dist-browser/browser/browser-version.json, dist-browser/browser/manifest.webmanifest
Get-Content dist-browser/browser/browser-version.json -Raw

# 4) 本地预览（使用构建同款 browser mode；base /ResumeForge/）
pnpm run preview:browser -- --port 4173 --strictPort
# 打开 http://localhost:4173/ResumeForge/
# 如 browser mode 使用 `--mode browser` 或 VITE_BROWSER_MODE=1，dev 用 pnpm run dev:browser
~~~

- **预览路径必须在 `/ResumeForge/` 下**：在根路径打开会资源 404，这不是构建失败。`preview:browser` 已带 `vite preview --mode browser`，与构建使用同一 `base`；直接运行 `pnpm run preview`（桌面模式）不会服务 `dist-browser/`。
- `vite preview` 的 SPA fallback 不等价于 Pages 的 `404.html` 行为，**深链 404 还要用线上 Pages 或一个按 `404.html` 回退的静态服务器验证**；本地用 `vite preview` 可先验证页面本身与 SW 行为。
- 本地生成版本 metadata 的脚本选项（可用于离线/固定时间）：
  - `node scripts/build-browser-version.mjs --out public/browser/browser-version.json --latest-release v2.6.6 --skip-gh-api --now 2026-12-28T00:00:00Z`
  - `node scripts/build-browser-sw.mjs --dist dist-browser --base /ResumeForge/`（若构建插件已生成，无需重复手跑；重跑会按当前 dist 重建 `sw.js`）。
- 浏览器 E2E 配置 `frontend/playwright.browser.config.ts`（`pnpm run test:browser`）：先 `pnpm run build:browser`；配置会用 `webServer` 自动启动 `vite preview --mode browser --host 127.0.0.1 --port 4174 --strictPort`，base URL 为 `http://127.0.0.1:4174/ResumeForge/`（可用 `BROWSER_E2E_PORT` / `BROWSER_E2E_BASE_URL` 覆盖，`BROWSER_E2E_NO_SERVER=1` 复用已有服务）；项目为 `chromium-desktop`、`firefox-desktop`、`webkit-desktop`、`android-chrome`（Pixel 7 仿真）、`iphone-safari`（iPhone 13 仿真）；输出到 `runtime/browser-e2e-output`、`runtime/browser-e2e-report`；页面截图由 `tests/browser/helpers.ts` 写入 `BROWSER_E2E_SCREENSHOT_DIR`（默认 `runtime/browser-e2e-screenshots`；上一版截图在 `runtime/browser-verification-20261228-2320/screenshots-final/`，本轮 E2E 截图在 `runtime/browser-ui-remediation-20261229-f5d9687d/shots/e2e-final-verified3/`，最终对照截图以交付报告为准）。首次本机运行如缺浏览器需先 `pnpm exec playwright install`。

~~~powershell
pnpm run build:browser
pnpm run test:browser
# 或只跑某个项目/文件：
pnpm exec playwright test --config playwright.browser.config.ts --project=chromium-desktop
~~~

- **E2E（5 项目矩阵）**：原有 7 个 spec：`frontend/tests/browser/{smoke,profile-jobs,resumes-tracker-interview,materials-search-data,ai,pwa,cross-browser}.spec.ts`；本轮新增 3 个界面 spec：`scrolling.spec.ts`、`navigation-shell.spec.ts`、`home-shared.spec.ts`（共 10 个）。**Chromium 跑全量扩展旅程；Firefox/WebKit/Android/iPhone 跑 `smoke.spec.ts` + `cross-browser.spec.ts` 数据旅程**；本轮新增 3 个 spec 在 `chromium-desktop` 与 `android-chrome` 运行，其余项目按门控跳过。上一版最终 **85 个用例 = 33 passed + 52 skipped + 0 failed**（日志 `runtime/browser-verification-20261228-2320/e2e-final2.log`，仅作历史基线）；本轮已实测：`scrolling.spec.ts` **6 passed / 6 skipped**、`navigation-shell.spec.ts` **4 passed / 4 skipped**、`home-shared.spec.ts` **4 passed / 4 skipped**（均 0 failed）；本轮最终全量 E2E `155 用例 = 47 passed / 108 skipped / 0 failed（日志 e2e-final-verified3.log；截图 shots/e2e-final-verified3/ 73 张）`。
- **本轮界面回归覆盖**：21 项导航与 9 个“仅桌面版”标签；11 个裁剪路由的页头桌面标题、仅桌面版标签、用途/限制/替代/数据保留/桌面下载/返回首页；主题切换/持久化/深色 token/无 `/api`；唯一主滚动区（桌面 1366×768、1024×600，手机 390×844 真实 CDP 触摸、844×390 横屏）、设置/资料末尾 CTA、导航与 Back/Forward 重置滚动；首页共享组件（空工作区、导入数据、保存态刷新、390 无横向溢出）；移动抽屉全量入口与使用指南。原有覆盖保留在上一版基线：首次说明/保留与裁剪路由/重定向/深链硬刷新/移动布局、资料/岗位/简历/投递/面试/资料箱/搜索、数据集与备份（导出、new/replace 导入、恢复点、损坏/未来格式拒绝且不丢数据）、AI 手动与直连（mock OpenAI，无真实密钥，含 401 与删除密钥）、PWA 离线/缓存白名单/重载/重启持久化。
- **日志与截图**：上一版在 `runtime/browser-verification-20261228-2320/`（`e2e-final2.log`、`screenshots-final/`、`pages-live/`、`unit-final2.log`、更新保护与往返报告）；本轮证据在 `runtime/browser-ui-remediation-20261229-f5d9687d/`（`checkpoint.md`、`shots/baseline/`、`shots/stage1/`、`shots/stage2/`、`shots/stage3-pages/`、`shots/pages-review/`、`shots/e2e-final-verified3/`、`stage1-scroll-e2e-final.log`、`stage2-shell-e2e-final.log`、`home-shared-e2e-rerun.log`、`targeted-unit.log` 等）。最终对照截图 `screenshots-final-verified4/` + `compare-report.json`、线上 `pages-live/` + `pages-live-report.json` 以最终交付报告为准。
- **PWA 更新保护（上一版实测，本轮未改）**：`runtime/browser-update-safety.mjs` → `runtime/browser-verification-20261228-2320/update-safety-report.json`：脏数据时点击「立即更新」被阻止并保留 waiting worker（页面与输入不丢），保存后应用更新、重载、数据保留、更新提示条消失；截图 `update-01-banner-dirty.png`、`update-02-blocked-dirty.png`、`update-03-after-update.png`。
- **桌面往返（上一版实测，本轮数据内核未改）**：`runtime/browser-desktop-roundtrip.mjs` + `verify_desktop_roundtrip.py` → `runtime/browser-verification-20261228-2320/{browser-roundtrip-report,desktop-roundtrip-verification}.json`、`browser-export-after-stage-a.zip`、`roundtrip-01..04-*.png`。浏览器导入 Stage A format 7 collection（2 个数据集、3 个附件、99 个已填字段），切到导入根数据集、新增岗位“浏览器新增岗位”后导出；桌面 2.6.6 导入 HTTP 200：4 个岗位、16 条资料条目、3 个附件 SHA-256 全匹配、`mail_credential=0` 且邮箱账户需重授权、LLM Key 为空、合成密钥零残留。本轮线上页面仍可导入桌面 format 7 collection/单包，最终复核见 `pages-live/pages-live-report.json` 与最终交付报告（部署后实测）。
- **构建与全量单测**：浏览器入口已隔离（Vite 插件把 `index.html` 入口指向 `src/browser/main.tsx`，桌面入口不再含浏览器分支，浏览器构建只产出自己的 chunk）；本轮未改构建脚本、依赖或入口，无新增依赖。上一版构建 `pnpm run build:browser` 成功，构建日志 `runtime/browser-verification-20261228-2320/final-browser-build.log` 记录 `version=2.6.6-browser.20261228.2be197f1`、`commit=2be197f1`、`release=v2.6.6`、`precache=24`；`dist-browser` 共 27 个文件，precache 不含 `sw.js`/`404.html`/`version.json`/`*.map`/`/api`。上一版最终全量单测 **1301 个测试文件全部通过；10390 passed / 1 skipped / 0 failed**（耗时 1619.11s；日志 `runtime/browser-verification-20261228-2320/unit-final2.log`），仅作历史基线。本轮已实测：导航单测 4 项、首页单测 3 项、lead-owned 定向单测 27 files / 206 tests、pages-ops 99 tests、pages-library 72 tests、`cjkRatchet` 19 passed / 1 skipped；本轮最终全量单测 `1303 个测试文件全部通过；10402 passed / 1 skipped / 0 failed（耗时 1257.07s；日志 unit-final-clean2.log，代码冻结后独占运行）`、静态检查 `全部通过：format:check、lint（0 errors，128 warnings）、typecheck、桌面 build、build:browser、pnpm audit（无已知漏洞）、结构守卫 17 passed、docs registry/PII`、最终提交 `be0b7252`（实现）+ `391b178e`（测试）+ 本文档提交（main HEAD）。
- `pnpm run dev:browser`（`vite --mode browser`）可用于开发期调试，但 Service Worker、子路径 404、真实构建产物行为仍以 `build:browser` + `preview:browser`/线上为准。

- 仓库级校验：`git diff --check`；改了 `docs/**`、`.github/**` 后运行 `python scripts/check_docs_pii.py`；文档登记已同步更新 `docs/doc-registry.json`/`docs/README.md`/`CHANGELOG.md`，并运行 `python scripts/check_docs_registry.py --check-index`。桌面版回归仍按 AGENTS.md 的前端/后端命令执行。
- 构建产物验收清单（发布前人工/自动核对）：
  - [ ] `index.html`、`404.html`、`sw.js`、`browser/browser-version.json`、`manifest.webmanifest`、`browser/icons/*`、`browser/empty-v7.db`、`assets/*.wasm` 均存在；
  - [ ] `404.html` 与 `index.html` 内容一致，资源路径带 `/ResumeForge/`；
  - [ ] `browserVersion` 的日期/commit 与本次提交一致；`latestDesktopRelease`、`summary` 合理或优雅为空；
  - [ ] `sw.js` 的 precache 只包含静态 app shell，不含 `/api`、个人数据、备份包、AI 响应、第三方来源、`404.html`、`*.map`；
  - [ ] 产物中不存在 API Key、真实用户数据、`.env`、本机绝对路径；
  - [ ] 桌面构建 `pnpm run build` 未受浏览器构建改动影响。

## 7. 回滚、重跑与版本修正

### 7.1 发布代码回滚（优先用 revert，不用 force-push）

1. **首选：在 `main` 上 `git revert <bad-commit>`**（如需多个提交按从新到旧 revert），推送后 `push main` 自动触发 Pages 重建与发布。保留完整历史、可审计、不会与其他人的提交冲突；不强制推送、不重写历史。
2. **重跑旧的成功运行**：在 Actions 里找到上一个正常的 `pages.yml` 运行，执行 **Re-run all jobs**；GitHub 会按该运行对应的提交重新构建并部署（artifact 已过期也没关系，重跑会重新构建）。需要时可用 `gh run rerun <run-id>`。注意：重跑也会用当前的 `CHANGELOG/Release` 重新生成版本 metadata，因此“相对 Release 的差异”可能与当时不同；这是预期行为。
3. **`workflow_dispatch` 不能指定旧分支**：它只在 `main` HEAD 上重建，因此不能用来回滚代码；它不是任意 ref 部署入口。
4. **不要**通过删除/禁用 `404.html`、手工替换 Pages artifact、改 Pages 源为分支来“回滚”。Pages 要求产物与提交对应，手工替换会让版本 metadata 与代码对不上。
5. 回滚/修复后按 `6` 冒烟：首页、深链刷新、SW 更新提示、备份导出/导入、AI 手动模式与一个核心页面。

### 7.2 回滚的数据兼容边界（比代码回滚更重要）

- **部署回滚不会回滚用户数据**：IndexedDB 里的数据集、附件、恢复点、AI 历史、偏好都留在用户浏览器；旧代码部署后读取的是同一份本地数据，不会自动恢复被新版本删除/修改的内容。需要找回旧数据只能靠用户自己的备份/恢复点。
- **本地数据版本只会向前**：如果回滚跨过了改变 `BROWSER_DATA_VERSION` 的构建（例如新版本已把本地记录升级到 v3，旧版只支持 v2），旧版遇到 `browserSchemaVersion > 2` 会以 `storage.futureVersion` 拒绝打开，避免旧代码写坏新数据。此时应尽快发布修复版（前向修复），并让用户保留站点数据、不要清除；必要时从升级前导出的备份恢复。**不得让用户“清站点数据”来适配回滚。**
- **备份格式与 schema 同样只向前**：浏览器版当前只接受桌面 `0042_job_queue_only` / format 1–7；若未来新版本升了格式/revision，旧版会拒绝新备份（`backup.unsupportedVersion` / `backup.unsupportedSchema`），并提示升级。回滚发布时必须评估这一点，在发布说明里如实说明兼容窗口；必要时保留旧版访问入口或先发带修复的前向版本。
- **Service Worker 缓存**：旧版 SW 会保留旧 shell，新版本提示更新；回滚部署后用户可能停在中间版本，引导用户刷新/接受更新即可。不要在发布说明里让用户清站点数据或清缓存来“修更新”，那可能连带清掉 IndexedDB 里的数据（尤其 Safari 等实现）。
- 桌面版与浏览器版通过全量备份往返；回滚浏览器代码不影响桌面数据与已导出备份文件（见 [browser-data-migration.md](browser-data-migration.md)）。

### 7.3 版本 metadata 修正

- 若 `latestDesktopRelease` 为空/错误：先确认 GitHub Release 已正式发布（不是草稿/预发布）、标签可解析为 `vX.Y.Z`；然后 `workflow_dispatch` 或重新触发 `release.published` 刷新；检查运行日志里 `gh api` 是否失败并回退到本地 tag（浅克隆可能没有 tag）。不要为了“让它显示对”在 workflow 里硬编码一个不可信的标签；仅本地测试可用 `BROWSER_LATEST_DESKTOP_RELEASE` / `--latest-release`。
- 若摘要为空：确认 `CHANGELOG.md` 有 `## Unreleased` 的 Added/Fixed/Changed 顶层 bullets，或当前 `main` 相对最新 Release 有非 merge/非 release chore 提交；空摘要时界面显示“暂无已整理差异”，这是允许的降级，不是部署失败。
- 若直接改 `frontend/public/browser/browser-version.json`：它只是构建输入/本地默认值，线上会被构建脚本覆盖；要改规则请改 `build-browser-version.mjs` 及其测试。

## 8. 排查手册

| 现象 | 先查什么 | 处理 |
| --- | --- | --- |
| Actions 在 install 步骤失败 | `pnpm-lock.yaml` 与 `package.json` 是否同步；是否使用 `--frozen-lockfile`；Node/pnpm 版本（Node ≥20.19、pnpm 12.21.0） | 本地 `pnpm install` 更新锁文件并提交；不要用不带 frozen 的安装绕过 |
| test / format / lint / typecheck 失败 | 报错文件与本地同命令结果 | 修根因后重跑；不要跳过门禁或放宽阈值；`format:check` 在 Windows 注意 CRLF（见 AGENTS.md），不要在错误行尾状态“修格式” |
| deploy 步骤失败 | Settings → Pages 是否 “GitHub Actions”；环境 `github-pages` 保护规则；权限是否含 `pages: write` + `id-token: write`；构建 job 是否成功；artifact 路径是否为 `frontend/dist-browser` | 修正设置/权限/路径后重跑；不要取消正在进行的 deploy |
| Pages 页面 404 / 空白 / 资源加载失败 | 是否在 `/ResumeForge/` 下访问；`base` 与仓库名/Pages 地址是否一致；`dist-browser/index.html` 与 `assets/` 是否上传；`404.html` 是否存在且与 `index.html` 相同；是否启用了自定义域/改名仓库 | 修 base/产物/Pages 设置后重跑；fork/自定义域要同步改 base、manifest 与 SW |
| 直接刷新深链 404（返回 GitHub 默认 404 或白屏） | 产物里 `404.html` 是否存在、是否为构建后的 `index.html`（绝对 `/ResumeForge/` 资源路径）；是否部署了正确 artifact；当前是否被缓存/旧 SW 控制 | 本地按 `5.3` 复现；重新构建上传；用无痕窗口/停用旧 SW 诊断；不要把 404.html 换成自定义静态说明页 |
| 部署成功但用户仍看到旧版本 | 版本 drawer 的 commit vs 部署提交；`browser-version.json` 的 `commit`/`builtAt`；是否处于 waiting 更新提示；是否被旧 SW/浏览器缓存控制 | 让用户点“立即更新”或稍后重开；核对部署 URL 与运行 commit；不要引导用户清站点数据；必要时重新发布修复版本 |
| 更新按钮点不了/被阻止 | 是否 dirty、正在保存或保存失败（`updateGuard` 检查未保存修改）；是否有 waiting worker（没有时更新不可应用）；是否离线（离线时点击「检查更新」会显示“当前离线，无法检查更新”，按钮本身不因离线禁用；应用更新需先联网） | 先保存/处理保存失败；保存后按钮才可用；无 waiting worker 时先重新打开/检查更新；见 [使用指南 `8.2`](browser-edition.md) |
| `browser-version.json` 404 或显示旧数据 | 构建是否生成 `browser/browser-version.json`；是否在 `/ResumeForge/browser/` 下请求；SW precache 是否包含；页面缓存/旧 SW | 重跑构建；核对产物与 SW 列表；客户端拉取用 `cache: no-store`；必要时重新部署 |
| `latestDesktopRelease` 为空/摘要为空 | Release 是否正式发布；`gh api` 是否失败（token/网络/限流）；本地 tag 是否存在；`CHANGELOG` 是否含 Unreleased | 重新触发 `release.published`/dispatch；检查日志；空摘要允许降级；不要硬编码 |
| `sw.js` 未注册/离线不可用 | 页面是否在 `/ResumeForge/` 作用域；是否 HTTPS（Pages 默认）；浏览器是否禁用 SW/无痕模式；`sw.js` 是否 200 且内容为生成的版本化 SW；scope 是否 `/ResumeForge/` | 修 base/scope/产物后重跑；Application → Service Workers 与 Cache Storage 查看；本地预览的 SW 行为不等价线上 |
| 安装应用入口不出现 | 是否 Chromium 系且满足安装条件；manifest 与图标是否 200；是否已通过 `beforeinstallprompt` 触发（`canInstall` 仅在有 deferred prompt 时为真）；Safari 需手动“添加到主屏幕” | 属浏览器能力差异，不一定是部署故障；界面按钮为「安装到桌面」（页头、版本与更新抽屉）或「安装浏览器应用」（设置页版本卡），只在实际可用时出现；不承诺所有浏览器都有安装提示 |
| 离线后打开是旧壳/深链失败 | SW 缓存是否包含 `index.html` 与静态资源；导航 network-first 回退逻辑；是否清除过缓存；是否处于旧 SW | 核对 `sw.js` 与缓存列表；更新到新版本；不要以清除站点数据作为常规修复 |
| 页面能打开但数据/备份不可用 | 是否加载到错误 origin（路径/端口变化导致 IndexedDB 不在同一源）；浏览器是否禁用存储；是否为无痕窗口；是否导入失败 | 见 [使用指南](browser-edition.md) 与 [数据迁移](browser-data-migration.md)；路径变化（含从 `/ResumeForge/` 换成自定义域）会被视为新源，旧数据不可见 |
| build 产物含 404/缺文件 | `build:browser` 是否失败但 workflow 继续；Vite 插件是否执行；路径是否对 | 查看构建日志；用 `6` 清单核对；不要让 upload 步骤在缺少 `index.html` 时继续 |

排查命令（GitHub CLI）：

~~~powershell
gh run list --workflow pages.yml --limit 10
gh run view <run-id> --log-failed
gh run rerun <run-id>
gh workflow run pages.yml -f reason="diagnose stale metadata"
gh api repos/<owner>/<repo>/pages
gh api repos/<owner>/<repo>/releases/latest --jq .tag_name
~~~

不要做：取消/强杀正在进行的 Pages 部署；在未评审的情况下手工替换 Pages 产物；把 API Key/邮箱凭据加成 Actions Secret 给静态站点用；在构建日志打印用户数据或密钥；为了绕过校验而删测试/放松门禁。

## 9. 发布与变更检查清单

**上一版首次部署（2026-12-29 初版 UI，历史记录，已完成）**：

- [x] Pages 已启用，Source = GitHub Actions；环境 `github-pages` 允许 `main`；仓库 Pages URL 为 `/ResumeForge/`。
- [x] `pages.yml`（name `Pages (Browser Preview)`）使用官方 Pages Actions；workflow 级仅 `contents: read`，build job 为 `contents: read` + `pages: write`，`id-token: write` 只授予 deploy job；`concurrency: pages` + `cancel-in-progress: false`；官方 Action 已锁 SHA。本轮未改。
- [x] 三个触发（push main / release.published / workflow_dispatch）均 checkout `main`（`fetch-depth: 0`）；`workflow_dispatch` 只有可选 `reason` 且写入运行摘要；仅用 `github.token`，没有额外 Secret。本轮未改。
- [x] 上一版 `build:browser` 产出 `dist-browser/`（`index.html`、`404.html`、`sw.js`、`version.json`、`browser/browser-version.json`、manifest、图标、空库、WASM）；桌面 `build` 通过；workflow 产物校验通过（run 52338184891 构建 job 成功）。
- [x] 版本 metadata 字段与生成规则符合 §4.2；`BROWSER_LATEST_DESKTOP_RELEASE` 注入与回退生效；`summary` 有 4 条内容。
- [x] SW 只缓存静态 shell；等待更新、`SKIP_WAITING`、旧缓存清理与离线回退按设计工作（上一版本地更新保护脚本与线上离线重载实测）。
- [x] 上一版首次部署后按 §5.3 复核真实 Pages 深链/404/PWA/离线/备份导出与核心页面；7 个 spec 按 5 项目矩阵实跑（85 用例 = 33 passed / 52 skipped / 0 failed，历史基线）；`pages.yml` 仍不含 E2E；移动端仅为 viewport 仿真。
- [ ] 回滚演练未执行（仅保留 runbook，见 §7）；不要求用户清站点数据。
- [x] 上一版文档与 `docs/doc-registry.json`/索引/CHANGELOG 已同步登记；本轮已同步更新。

**本轮界面返工（起点 `f5d9687d`）发布检查（最终验证结果）**：

- [x] 改动范围仅 UI/布局/共享外壳/主题/首页与页面样式及对应 6 篇文档；无新增依赖；数据 schema、IndexedDB 版本、备份格式与内容、站点 origin 均未改。
- [x] 定向单测与界面 E2E 已跑：导航 4、首页 3、lead-owned 27 files / 206 tests、pages-ops 99、pages-library 72、`cjkRatchet` 19 passed / 1 skipped；`scrolling.spec.ts` 6 passed / 6 skipped、`navigation-shell.spec.ts` 4 passed / 4 skipped、`home-shared.spec.ts` 4 passed / 4 skipped（详见 §6）。
- [x] 最终全量单测：`1303 个测试文件全部通过；10402 passed / 1 skipped / 0 failed（耗时 1257.07s；日志 unit-final-clean2.log，代码冻结后独占运行）`。
- [x] 最终全量 E2E：`155 用例 = 47 passed / 108 skipped / 0 failed（日志 e2e-final-verified3.log；截图 shots/e2e-final-verified3/ 73 张）`。
- [x] 静态检查（build / format / lint / typecheck / audit）：`全部通过：format:check、lint（0 errors，128 warnings）、typecheck、桌面 build、build:browser、pnpm audit（无已知漏洞）、结构守卫 17 passed、docs registry/PII`。
- [x] 最终提交：`be0b7252`（实现）+ `391b178e`（测试）+ 本文档提交（main HEAD）。
- [x] 本轮 Pages 部署 run见最终交付报告（`pages-live/pages-live-report.json`）；线上版本：`browser/browser-version.json`（部署后 commit 为本次 main HEAD）；线上实测（首页、21 项导航与 9 个“仅桌面版”标签、11 个说明页、主题持久化、滚动、深链/404、SW/离线、备份导入）：`pages-live/pages-live-report.json` 与最终交付报告（部署后实测）（已完成）。
- [ ] 线上 format 7 collection/单包导入复核（本轮数据内核未改，最终以 `pages-live/pages-live-report.json` 与最终交付报告（部署后实测） 为准）。
- [x] 文档 registry/index/CHANGELOG 已同步更新；`check_docs_pii.py` 与 `check_docs_registry.py --check-index` 已通过。
- [ ] 真实回滚演练未执行（runbook 见 §7）；自动更新与数据兼容边界仍按 §7.2 评估。

## 10. 验证状态、证据与校准项

- **上一版交付基线（2026-12-29 初版 UI，历史对照）**：`.github/workflows/pages.yml`、`package.json` 的 `dev:browser`/`build:browser`/`preview:browser`/`test:browser`、`vite.config.ts` 的 `browserEditionPlugin`、PWA 接线与浏览器入口隔离均已落盘；上一版构建日志 `runtime/browser-verification-20261228-2320/final-browser-build.log`：`version=2.6.6-browser.20261228.2be197f1`、`commit=2be197f1`、`release=v2.6.6`、`precache=24`；`dist-browser` 共 27 个文件，precache 不含 `sw.js`/`404.html`/`version.json`/`*.map`/`/api`；`browser/browser-version.json` 的 `summary.source="changelog"`、4 条 Unreleased 条目。上一版局部复跑：`node --test scripts/build-browser-version.test.mjs scripts/build-browser-sw.test.mjs` 23 项、PWA Vitest 52 项、AI 8 文件 108 项、core 备份/迁移 11 文件 103 项；全量单测 1301 文件 / 10390 passed / 1 skipped / 0 failed；E2E 85 用例 = 33 passed + 52 skipped + 0 failed（7 个 spec、5 项目矩阵）；PWA 更新保护与桌面往返脚本均已实跑（见 §6）。本轮未改构建脚本、依赖或 PWA/数据内核，以上仅作历史对照。
- **上一版真实 Pages 验收（2026-12-29，历史）**：run [52338184891](https://github.com/magicapple123/ResumeForge/actions/runs/52338184891) 与 [52345077654](https://github.com/magicapple123/ResumeForge/actions/runs/52345077654) 为上一版界面历史记录，不代表本轮界面；线上地址仍为 <https://magicapple123.github.io/ResumeForge/>。上一版线上产品构建 `2.6.6-browser.20261228.67b32df8`；已验证首页/版本抽屉/SW 注册（scope `/ResumeForge/`）、`/jobs` 与 `/apply` 深链 404 外壳、岗位刷新保持、离线重载与备份导出（证据 `runtime/browser-verification-20261228-2320/pages-live/`）；仅 push main 触发过线上运行，`release.published`/`workflow_dispatch` 尚无线上运行记录。真实回滚（revert + 重跑）未执行，runbook 见 §7。
- **本轮最终验证结果**：最终全量单测 `1303 个测试文件全部通过；10402 passed / 1 skipped / 0 failed（耗时 1257.07s；日志 unit-final-clean2.log，代码冻结后独占运行）`；最终全量 E2E `155 用例 = 47 passed / 108 skipped / 0 failed（日志 e2e-final-verified3.log；截图 shots/e2e-final-verified3/ 73 张）`；静态检查（build/format/lint/typecheck/audit）`全部通过：format:check、lint（0 errors，128 warnings）、typecheck、桌面 build、build:browser、pnpm audit（无已知漏洞）、结构守卫 17 passed、docs registry/PII`；最终提交 `be0b7252`（实现）+ `391b178e`（测试）+ 本文档提交（main HEAD）；Pages 部署 run见最终交付报告（`pages-live/pages-live-report.json`）；线上版本 `browser/browser-version.json`（部署后 commit 为本次 main HEAD）；线上实测 `pages-live/pages-live-report.json` 与最终交付报告（部署后实测）。本轮证据目录 `runtime/browser-ui-remediation-20261229-f5d9687d/`；最终对照截图 `screenshots-final-verified4/` + `compare-report.json` 与线上 `pages-live/` + `pages-live-report.json` 以最终交付报告为准。
- **已知校准项 / 待确认**：
  - `pages.yml` 的 git tag 回退目前是 `git tag --list 'v*' --sort=-v:refname | head -n 1`，若 GH API 失败且存在预发布 tag，可能把预发布当成“最新桌面正式发行版”；需要时在 workflow 里过滤预发布后缀或只接受稳定 tag（脚本自身在无 env 覆盖时已区分稳定/预发布）。本轮未改。
  - `docs/doc-registry.json`、`docs/README.md`、`CHANGELOG.md` 本轮已同步更新。
  - `browserCommon.error.backupUnsupportedSchema` 对 1.x 包也提示“用桌面 2.6.6 打开并重新导出”，与“1.x 不兼容 2.x”的规则存在措辞风险，建议后续确认文案。
  - **已知边界（需人工验证）**：真机 iOS/Android 上的安装/存储回收/打印下载；真实模型 provider 的 CORS/限流/计费/超时；自动文件备份在真实浏览器上的权限过期与写入时机；不同浏览器打印分页；浏览器扩展、企业策略、隐私模式与系统清理工具对站点存储的影响。
