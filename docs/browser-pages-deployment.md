# 简历通轻量版（ResumeForge Lite）构建、GitHub Pages 部署与回滚

> 面向维护者。轻量版是一个**纯静态 PWA**：由 GitHub Actions 构建并发布到 GitHub Pages，没有服务器、云数据库或运行时密钥；数据只存在访问者自己的浏览器里（见 [使用指南与数据风险](browser-edition.md)）。
>
> 线上地址：<https://magicapple123.github.io/ResumeForge/>。本文按当前仓库里的 `.github/workflows/pages.yml`、`frontend/package.json` 的 `build:browser` 脚本、`frontend/vite.config.ts` 的 `browserEditionPlugin`、`frontend/scripts/build-browser-sw.mjs` 与 `frontend/scripts/browser-pages-smoke.mjs` 校准；**最终以仓库实际文件为准**。具体部署 run 号、线上版本与实测记录见当轮交付台账与交付报告，本文不写死数字。
>
> 相关文档：[架构与接口约定](browser-architecture.md) · [功能矩阵与裁剪清单](browser-feature-matrix.md) · [数据兼容与迁移](browser-data-migration.md) · [使用指南与数据风险](browser-edition.md) · [AI 协作](browser-ai.md)。

## 1. 部署形态与边界

- 产物目录：`frontend/dist-browser/`（独立构建口味：`vite build --mode browser`，或 `VITE_BROWSER_MODE=1`；base 固定 `/ResumeForge/`）。`pnpm run build:browser` 会先执行 `tsc --noEmit`。
- 运行环境：仅静态文件 + Service Worker。**没有** FastAPI、数据库、对象存储或边缘函数，不依赖任何运行时密钥。用户数据只在各自浏览器的 IndexedDB（`resumeforge-browser`）中，部署或回滚不会上传、修改或删除任何用户数据。
- 关键产物：
  - `index.html`：SPA 入口（构建时把入口脚本替换为 `/src/browser/main.tsx`，并注入 manifest、theme-color、apple-touch-icon）；
  - `404.html`：构建后 `index.html` 的副本，用于 Pages 子路径深链回退（见 §5）；
  - `assets/*`：带哈希的 JS/CSS chunk（八个页面组件按路由懒加载）、SQLite WASM 与启动脚本等；
  - `sw.js`：版本化 Service Worker（作用域 `/ResumeForge/`，内容由 `build-browser-sw.mjs` 生成）；
  - `browser/browser-version.json`：构建注入的版本/差异 metadata；
  - `version.json`：口味标记（`{"version":"<browserVersion>","flavor":"browser"}`）；
  - `browser/manifest.webmanifest`、`browser/icons/*`、`browser/empty-v7.db`：PWA manifest、图标与空工作区种子；
  - `fonts/*`：四套开源 PDF 字体（`NotoSansSC-Regular.ttf`、`NotoSerifSC-Regular.otf`、`LXGWWenKaiLite-Regular.ttf`、`Tinos-Regular.ttf`，均附 OFL 许可）；**不预缓存**，导出 PDF 时按需 fetch；
  - `ocr/*`：Tesseract 中文/英文语言包、worker 与 core WASM（约 15 MB）；**不预缓存**，首次识别截图时运行时缓存。
- 构建产物中不得出现密钥、真实用户数据、`.env` 或本机路径。Pages 工作流只使用 `GITHUB_TOKEN`（workflow 级 `contents: read` + Pages 部署权限），不需要添加任何仓库 Secret。
- 仓库里的 `frontend/public/browser/browser-version.json` 只是本地/构建默认输入；线上以 `dist-browser/browser/browser-version.json` 为准，每次构建都会重新生成，不要手工编辑它充当发布版本。

## 2. 触发方式与输入

工作流：`.github/workflows/pages.yml`（名称 **Pages (Browser Preview)**）。

| 触发 | 行为 | 代码来源 |
| --- | --- | --- |
| `push` 到 `main` | 校验 → 构建桌面版与浏览器版 → 产物校验 → Chromium 业务冒烟 → 发布到 Pages | 本次 push 的 `main` HEAD |
| `release.published` | 重新构建/发布：刷新 `latestDesktopRelease` 与「相对最新 Release」的差异摘要；**不部署 Release tag** | 始终 checkout `main` 当前 HEAD |
| `workflow_dispatch` | 手动重建并发布；可选 `reason` 写入运行摘要 | `main` 当前 HEAD |

- `release.published` 只影响版本 metadata（最新桌面正式发行版与差异摘要），不把浏览器版切到 Release tag；发布说明与浏览器构建来自同一份主线代码。
- `workflow_dispatch` 只有一个可选输入 `reason`（写入 `GITHUB_STEP_SUMMARY`，不影响构建、不绕过校验），**不提供任意分支/标签输入**；要发布旧代码请按 §7 回滚。
- `PR`、普通分支 push、tag push 不触发 Pages 部署；预览走本地构建（§6）。
- 示例（GitHub CLI，首次使用先 `gh auth login`）：

~~~powershell
gh workflow run pages.yml -f reason="refresh latest release metadata"
gh run list --workflow pages.yml
~~~

## 3. 权限、并发与环境

- **权限最小化**：workflow 级只有 `contents: read`；build job 为 `contents: read` + `pages: write`（`actions/configure-pages` 需要读取 Pages 元数据，不授予 `id-token: write`）；`pages: write` 与 `id-token: write` 只授予 deploy job。没有 `packages`、`issues`、`pull-requests` 等权限。
- **并发**：`concurrency: group: pages`、`cancel-in-progress: false`——同一时间只允许一个 Pages 部署，新的运行排队等待，**不会取消正在进行的部署**。不要为了「让新提交先上」手动取消正在运行的部署。
- **环境**：deploy job 绑定 `github-pages` 环境，由 `actions/deploy-pages` 发布。仓库 Pages 设置必须是 **Settings → Pages → Build and deployment → Source: GitHub Actions**（分支直发不会生成 `404.html` / `sw.js` / 版本 metadata）。
- **Runner 配置**：`ubuntu-latest`，Node `22`，pnpm `12.21.0`，build job `timeout-minutes: 60`（全量前端测试在共享 runner 上约 44–46 分钟，低于 60 会整单取消）；官方 Actions 均锁 SHA：`actions/checkout@v7.0.1`、`pnpm/action-setup@v6.1.1`、`actions/setup-node@v7.1.0`、`actions/configure-pages@v5`、`actions/upload-pages-artifact@v3`（`path: frontend/dist-browser`）、`actions/deploy-pages@v4`。
- 静态站点没有跨域/回源配置需求；同源范围仅 `/ResumeForge/`，Service Worker 也只控制该作用域。

## 4. 构建步骤与版本 metadata

### 4.1 工作流实际步骤（build job）

1. `actions/checkout`：`ref: main`、`fetch-depth: 0`（三个触发都取 `main`，便于读取 tag 与 `git log <release>..HEAD`）。
2. 安装 pnpm `12.21.0`、Node `22`，启用 pnpm 锁文件缓存，`pnpm install --frozen-lockfile`（锁文件不一致直接失败）。
3. 全量前端校验：`pnpm run test`（Vitest）、`pnpm run format:check`、`pnpm run lint`、`pnpm run typecheck`；任一失败即不部署。
4. 桌面构建回归：`pnpm run build`。
5. **同步守卫**：`python3 scripts/update_browser_lite_parity.py --check`（校验 `docs/browser-lite-parity.json` 的桌面源码指纹、Lite 实现/测试 glob 与已移除路由登记；不一致直接失败）。
6. 解析最新桌面正式 Release（`gh api repos/<repo>/releases/latest --jq .tag_name`；失败时回退 `git tag --list 'v*' --sort=-v:refname | head -n 1`，仍为空不阻断构建）；结果经 `BROWSER_LATEST_DESKTOP_RELEASE` 传给浏览器构建。
7. 构建浏览器版：`pnpm run build:browser`（`tsc --noEmit && vite build --mode browser`，输出 `frontend/dist-browser/`，base `/ResumeForge/`）。
   - `browserEditionPlugin`：`index.html` 入口改为 `/src/browser/main.tsx`（桌面入口不再含浏览器分支）；注入 manifest / theme-color / apple-touch-icon；调用 `build-browser-version.mjs` 生成 `browser/browser-version.json`；调用 `build-browser-sw.mjs` 生成版本化 `sw.js`；写入 `version.json` 口味标记；复制 `index.html` → `404.html`；日志打印 `[browser-build] version=… commit=… release=… sw=… precache=…`。
8. **产物静态校验**（workflow 内联 node 断言）：`dist-browser/index.html`、`404.html`、`sw.js`、`browser/browser-version.json`、`browser/manifest.webmanifest` 存在；`index.html` 含 `/ResumeForge/browser/manifest.webmanifest`；`sw.js` 含 `/ResumeForge/`、含 `assets/*.js` 条目、**不含 `resume_forge.db`**；`browser-version.json` 的 `flavor==='browser'` 且有 `browserVersion`、`commit`。
9. **Chromium 业务冒烟**：`pnpm exec playwright install --with-deps chromium` 后启动 `vite preview --mode browser --port 4175`，运行 `node scripts/browser-pages-smoke.mjs`（`BROWSER_SMOKE_URL=http://127.0.0.1:4175/ResumeForge/`）。冒烟覆盖：干净配置完成首次说明并进入工作区、制作台新建空白简历→改标题→保存→刷新后仍在、设置页导出全量备份得到真实 ZIP、390×844 移动视口触摸滚动、无页面异常。任一步失败即不部署。
10. `actions/configure-pages` → `actions/upload-pages-artifact`（`path: frontend/dist-browser`）→ 写运行摘要（触发事件、构建 commit、桌面 Release、browserVersion、`reason`）。
11. 独立 deploy job：`environment: github-pages`，`actions/deploy-pages` 发布并输出 `page_url`。

> **工作流不跑浏览器 E2E**：`pages.yml` 只跑 `pnpm run test`（全量 Vitest）、格式/lint/typecheck、桌面构建、parity 守卫、浏览器构建、产物静态校验与 Chromium 业务冒烟，**不运行** `frontend/tests/browser/` 的 Playwright 五项目矩阵，也不跑后端测试；E2E 由本地 `pnpm run test:browser` 或定向命令实跑（§6）。冒烟覆盖的是最小可发布路径，不替代完整 E2E。
>
> 校验门禁不得为了让发布通过而跳过或放宽（尤其 `--frozen-lockfile`、`format:check`、`lint`、`typecheck`、`pnpm run test`、parity 守卫与冒烟）。构建只读仓库，不读写用户数据，不调用外部模型或邮件服务。

### 4.2 版本 metadata 生成规则

产物：`dist-browser/browser/browser-version.json`（脚本 `frontend/scripts/build-browser-version.mjs`，默认输出到 `frontend/public/browser/browser-version.json`，可用 `--out` 指定）。字段（`BrowserVersionInfo`）：

| 字段 | 生成规则 |
| --- | --- |
| `schemaVersion` | 固定 `1` |
| `flavor` | 固定 `browser` |
| `browserPreviewLabel` | `Browser Preview`（界面另有本地化「轻量版 · 提前预览」标签） |
| `appVersion` | `frontend/package.json` 的 `version`（当前 2.6.6） |
| `browserVersion` | `<appVersion>-browser.<UTC YYYYMMDD>.<shortCommit>`（无 git 时为 `nogit`） |
| `commit` / `commitFull` | 构建提交的短/完整 SHA；git 不可用时留空 |
| `builtAt` / `generatedAt` | 本次构建时间（ISO UTC；本地可用 `--now` 固定），两者相同 |
| `latestDesktopRelease` | 最新桌面**正式** Release 标签（规范化为 `vX.Y.Z`）；来源优先级：`--latest-release` / `BROWSER_LATEST_DESKTOP_RELEASE` → `gh api .../releases/latest` → 本地 git 标签；无则空串并在构建日志告警 |
| `desktopReleaseUrl` | `https://github.com/magicapple123/ResumeForge/releases`（固定仓库地址） |
| `minDataFormat` | `7`（当前备份格式上限 / 最低兼容数据格式，随契约更新） |
| `minDesktopVersion` | `2.6.6`（当前最低兼容桌面版） |
| `summary.source` | `changelog` / `git` / `changelog+git` / `none` |
| `summary.items` | 展示用合并摘要：先 `unreleasedItems`，再 `commitSubjects`，去近似重复 |
| `summary.unreleasedItems` | 从 `CHANGELOG.md` 的 `## Unreleased` 取 `Added` / `Fixed` / `Changed` 顶层 bullet；取加粗标题或首句、去 Markdown、截断 120 字符 |
| `summary.commitSubjects` | `git log <latestRelease>..HEAD` 中非 merge、非 `chore(release)` 的提交；去 Conventional Commits 前缀并去重 |

- 缺失 `CHANGELOG.md`、无 Unreleased、无 tag、无 git、`gh` 失败都**优雅降级**：对应字段为空/空数组，`source` 为 `none` 或仅 `git`，不抛错、不伪造内容；界面在 `items` 为空时显示「暂无已整理差异」。
- 本地离线可用 `--skip-gh-api`、`--latest-release v2.6.6`、`--now <ISO>`（只用于本地构建与测试；线上由 workflow 注入 `BROWSER_LATEST_DESKTOP_RELEASE`）。
- 版本 metadata 是**公开信息**，不包含用户数据或密钥；不要往里加入内部主机名、私有 Issue 或未公开敏感细节。

### 4.3 版本展示与更新链路

- SW 注册（`core/pwa.ts`）：只接受同源、位于固定作用域 `/ResumeForge/` 内的 `./sw.js`，`updateViaCache: "none"`；非 http(s) 或作用域外标记 `pwa.unsupported` 不注册。缓存名 `resumeforge-browser-shell-<browserVersion>-<commit>`；新 `sw.js` 安装后停在 waiting，**不自动 skipWaiting**。
- 页头版本徽标打开版本说明弹层；`UpdatePrompt` 在检测到 waiting worker 时提示「新版本已就绪」（「立即更新」「稍后」「版本详情」）。`V3Shell` 把 `updateBlocked = dirty || saving || error || 文字模拟面试进行中` 传给 `UpdatePrompt`，并叠加其它标签页的未保存/面试状态（`updateTabCoordinator`）；被阻止时不发送 `SKIP_WAITING`、不刷新，只提示先保存或等待。状态干净后发送 `SKIP_WAITING`，等新 worker 接管（`controllerchange`/`activated`，默认超时 10 秒）后重载；超时/失败显示「更新切换失败，请刷新页面后重试」。新 worker activate 时清理旧 `resumeforge-browser-shell-*` 缓存并 `clients.claim()`、广播 `SW_ACTIVATED`。
- 版本 metadata 由 `core/version.ts` 以 `cache: "no-store"` 拉取 `${base}browser/browser-version.json`，校验 `schemaVersion===1`、`flavor==="browser"`、`browserVersion` 等后采用；网络/HTTP/JSON/校验失败时降级为不可用状态并提供重试，不伪装成正常版本。版本弹层分区显示当前构建（浏览器版本 / 应用版本 / 提交 / 构建时间）、最新桌面正式版、主要差异摘要、兼容范围（最低数据格式 / 最低兼容桌面版）、安装与更新。

### 4.4 Service Worker 预缓存与运行时缓存（`build-browser-sw.mjs` + `browser-sw.template.js`）

- **预缓存（install 时 `cache.addAll`）只收**：`index.html`；`index.html` 实际引用的 `assets/*`（入口脚本、样式、modulepreload）；启动必需的 `*.wasm` 与 `assets/sqlite3*.js`；`browser/browser-version.json`、`browser/manifest.webmanifest`、`browser/empty-v7.db`、`browser/icons/*.png`（以及根目录图标）。`sw.js`、`404.html`、`version.json`、`*.map` 永不预缓存。
- **懒加载 chunk 不预缓存**：八个页面组件用 `React.lazy` 拆包，制作台的 `pdf-lib`/`fontkit`/`pdfjs` 与 `/ai` 的运行器都不在首屏；它们首次被请求时由 fetch 处理器的运行时缓存（cache-first，成功同源 basic 响应才写入）缓存。
- **字体不预缓存也不进 SW 缓存**：`public/fonts/*` 复制为 `fonts/*`，只在导出某套字体时按需 fetch，由浏览器 HTTP 缓存管理；下载失败直接报错（`PdfFontLoadError`），不静默换字体。
- **OCR 运行时缓存**：`ocr/*.js|wasm|gz` 仅在用户真正做截图识别后请求并写入缓存。
- 导航请求 network-first，失败或静态托管返回 404 时回退缓存的 `index.html`；跨源请求、非 GET、路径含 `api/auth/login/logout/oauth/token/tokens/secret/secrets/backup/backups/export/exports/download/downloads/upload/uploads` 段的请求一律不经 Cache Storage；`message` 处理 `SKIP_WAITING` 与 `GET_VERSION`。

## 5. 子路径部署与深链 404

- GitHub Pages 是静态托管，没有服务器 rewrite；构建把 `index.html` 原样复制为 `404.html`，Pages 对 `/ResumeForge/ai`、`/ResumeForge/resumes/edit` 等深链返回 `404.html` 外壳，React Router 再按 URL 渲染。`404.html` 必须是构建后的 `index.html` 副本，且不进预缓存（导航回退用缓存的 `index.html`）。
- 服务端状态码仍是 404（GitHub Pages 限制）；应用能正常加载并渲染页面即可，不承诺 200 语义。
- base 固定 `/ResumeForge/`：manifest 的 `id/start_url/scope`、图标、SW 作用域与导航回退都基于它。fork 后仓库名不同、使用自定义域或部署到根路径时，必须同步改 Vite base、manifest、SW base/scope 与工作流参数；首发布只面向本仓库 `/ResumeForge/`，不宣称支持任意子路径。
- 应用内跳转使用 React Router `Link`/`navigate`；已移除模块路径（`/apply`、`/mail`、`/tracker`、`/knowledge`、`/favorites`、`/trash`、`/resumes/external`、`/search` 等）与未知路径都渲染同一个 `OnlyDesktopPage`（「该功能已移至桌面完整版」+ 返回首页 + 下载桌面版），不再有逐模块「仅桌面版」页面，也不再把 `/favorites`、`/trash` 重定向到筛选视图。
- `?tab=backup` 等旧设置深链在设置页被归一到对应分区；查询参数（`/jobs?favorite=1`、`/jobs?import=1`、`/ai?workflow=…`、`/interview?tab=bank|review`）由客户端读取。

## 6. 本地构建、预览与验证

以下命令在 `frontend/` 执行（`dev:browser`、`build:browser`、`preview:browser`、`test:browser` 已在 `package.json` 落盘）：

~~~powershell
cd frontend
pnpm install --frozen-lockfile

# 1) 静态校验与定向单测
pnpm run typecheck
pnpm run lint
pnpm run format:check
pnpm exec vitest run src/browser
node --test scripts/build-browser-version.test.mjs scripts/build-browser-sw.test.mjs

# 2) 构建浏览器版（输出 dist-browser/，base /ResumeForge/）
$env:BROWSER_SKIP_GH_API = "1"
$env:BROWSER_LATEST_DESKTOP_RELEASE = "v2.6.6"
pnpm run build:browser

# 3) 检查关键产物
Test-Path dist-browser/index.html, dist-browser/404.html, dist-browser/sw.js, dist-browser/version.json
Test-Path dist-browser/browser/browser-version.json, dist-browser/browser/manifest.webmanifest
Get-Content dist-browser/browser/browser-version.json -Raw

# 4) 本地预览（必须带 browser mode；base /ResumeForge/）
pnpm run preview:browser -- --port 4173 --strictPort
# 打开 http://localhost:4173/ResumeForge/
~~~

- 预览路径必须在 `/ResumeForge/` 下；直接用桌面 `pnpm run preview` 不会服务 `dist-browser/`。`vite preview` 的 SPA fallback 不等价于 Pages 的 `404.html`，深链 404 还需线上 Pages 或按 `404.html` 回退的静态服务器验证；`dev:browser` 不注册/验证 SW。
- 需要离线固定 metadata 时：`node scripts/build-browser-version.mjs --out public/browser/browser-version.json --latest-release v2.6.6 --skip-gh-api --now 2026-12-28T00:00:00Z`；`node scripts/build-browser-sw.mjs --dist dist-browser --base /ResumeForge/` 可单独重生成 `sw.js`（构建插件已生成时无需手跑）。
- **Playwright E2E**：配置 `frontend/playwright.browser.config.ts`（`pnpm run test:browser`），`testDir` 为 `tests/browser/`，`webServer` 在 `127.0.0.1:4174` 启动 `vite preview --mode browser`（可用 `BROWSER_E2E_PORT` / `BROWSER_E2E_BASE_URL` 覆盖，`BROWSER_E2E_NO_SERVER=1` 复用已有服务）；五个项目：`chromium-desktop`、`firefox-desktop`、`webkit-desktop`、`android-chrome`（Pixel 7 仿真）、`iphone-safari`（iPhone 13 仿真）；`workers: 1`、`retries: 0`；报告在 `runtime/browser-e2e-report`。当前 spec 为 `tests/browser/{lite,rework-r01-r03,rework-r04-r14}.spec.ts` 与 `helpers.ts`；旧版 10 个扩展旅程 spec 归档在 `tests/browser-legacy/`，只作历史参考、不参与当前 `test:browser`。首次本机运行缺浏览器时先 `pnpm exec playwright install`。

~~~powershell
pnpm run build:browser
pnpm run test:browser
pnpm exec playwright test --config playwright.browser.config.ts --project=chromium-desktop
# 单独复核 Pages 冒烟脚本（对任意已启动的 preview 实例）：
$env:BROWSER_SMOKE_URL = "http://127.0.0.1:4173/ResumeForge/"
node scripts/browser-pages-smoke.mjs
~~~

- 移动端只用 viewport 仿真（`android-chrome` / `iphone-safari` 与冒烟中的 390×844 触摸滚动），**不是真机结论**；真机安装、存储回收、下载位置、打印分页与字体渲染仍属人工验证边界。
- 仓库级检查：`git diff --check`；改了 `docs/**` 后运行 `python scripts/check_docs_pii.py` 与 `python scripts/check_docs_registry.py --check-index`（文档登记表/索引同步更新）；改了 `docs/browser-lite-parity.json` 或桌面被指纹覆盖的源码后运行 `python scripts/update_browser_lite_parity.py --check`。

**构建产物验收清单（发布前核对）**：

- [ ] `index.html`、`404.html`、`sw.js`、`version.json`、`browser/browser-version.json`、`browser/manifest.webmanifest`、`browser/icons/*`、`browser/empty-v7.db`、`assets/*.wasm` 均存在；
- [ ] `404.html` 与 `index.html` 内容一致，资源路径带 `/ResumeForge/`；
- [ ] `browserVersion` 的日期/commit 与本次提交一致；`latestDesktopRelease`、`summary` 合理或优雅为空；
- [ ] `sw.js` 的 precache **不含**懒加载 chunk、`fonts/*`、`ocr/*`、`sw.js`、`404.html`、`version.json`、`*.map`、`/api`、`resume_forge.db`；
- [ ] 产物中不存在 API Key、真实用户数据、`.env`、本机绝对路径；
- [ ] 桌面构建 `pnpm run build` 未受浏览器构建改动影响；parity 守卫 `--check` 通过。

## 7. 回滚、重跑与版本修正

### 7.1 发布代码回滚（优先 revert，不用 force-push）

1. 首选在 `main` 上 `git revert <bad-commit>` 并推送，`push main` 自动触发重建与发布；保留历史、可审计。
2. 或在 Actions 里对旧的成功运行执行 **Re-run all jobs**（`gh run rerun <run-id>`）：会按该运行对应提交重新构建，但版本 metadata 会用当前的 CHANGELOG/Release 重新生成，差异摘要可能与当时不同，属预期行为。
3. `workflow_dispatch` 只在 `main` HEAD 重建，不能指定旧分支，不是回滚入口；不要手工替换 Pages artifact、删除 `404.html` 或把 Pages 源改成分支。
4. 回滚后按 §6 冒烟：启动、制作台保存、备份导出、业务冒烟脚本、深链刷新。

### 7.2 回滚的数据兼容边界

- 部署回滚不会回滚用户数据：IndexedDB 里的库、附件、偏好、AI 历史与旧记录都留在用户浏览器；旧代码读到的是同一份本地数据。轻量版没有自动备份/恢复点/回收站，找回旧数据只能靠用户自己导出的备份。
- 本地数据版本只向前：`BROWSER_DATA_VERSION` 当前为 2；若回滚跨过升版本改动，旧版遇到 `browserSchemaVersion > 2` 会以 `storage.futureVersion` 拒绝打开。应尽快发修复版（前向修复），让用户保留站点数据、不要清站点数据。
- 备份格式与 schema 同样只向前：浏览器只接受桌面 `0042_job_queue_only` / epoch 2 / format 1–7，且覆盖恢复只接受 `source_edition:"lite"` 的单库包（见 [browser-data-migration.md](browser-data-migration.md)）；回滚发布时要评估兼容窗口并如实说明。
- Service Worker 缓存：旧版 SW 会保留旧 shell，新版本提示更新；回滚后用户可能停在中间版本，引导刷新/接受更新即可。**不要**在发布说明里让用户清站点数据或清缓存来「修更新」。

### 7.3 版本 metadata 修正

- `latestDesktopRelease` 为空/错误：确认 Release 是正式发布（非草稿/预发布）且标签可解析为 `vX.Y.Z`，再 `workflow_dispatch` 或重新触发 `release.published`；不要硬编码不可信标签（仅本地测试用 `BROWSER_LATEST_DESKTOP_RELEASE` / `--latest-release`）。
- 摘要为空：确认 `CHANGELOG.md` 有 `## Unreleased` 的 Added/Fixed/Changed bullet，或 `main` 相对最新 Release 有非 merge/非 release chore 提交；空摘要允许降级，不是部署失败。
- 直接改 `frontend/public/browser/browser-version.json` 只是改本地输入，线上会被构建覆盖；要改规则请改 `build-browser-version.mjs` 及其测试。

## 8. 排查手册

| 现象 | 先查什么 | 处理 |
| --- | --- | --- |
| install 步骤失败 | `pnpm-lock.yaml` 与 `package.json` 是否同步；是否 `--frozen-lockfile`；Node/pnpm 版本（Node ≥20.19、pnpm 12.21.0） | 本地 `pnpm install` 更新锁文件并提交；不要绕过 frozen |
| test / format / lint / typecheck 失败 | 报错文件与本地同命令结果 | 修根因；不要跳过门禁或放宽阈值；Windows 注意行尾（见 AGENTS.md） |
| `Browser Lite parity registry guard` 失败 | `python scripts/update_browser_lite_parity.py --check` 的差异输出：桌面被指纹覆盖源码是否改动、Lite 实现/测试 glob 是否缺失、`excludedDesktopRoutes` 与新路由是否一致 | 审核桌面改动是否影响 Lite，必要时同步实现/测试后 `--write` 刷新指纹；**不能**直接 `--write` 绕过 |
| `Browser business smoke (Chromium)` 失败 | 冒烟日志里的 `not ok` 步骤：首次说明、制作台保存刷新、导出备份下载、移动滚动、pageerror | 本地按 §6 复跑 `browser-pages-smoke.mjs` 定位；修根因，不要删冒烟步骤 |
| deploy 步骤失败 | Pages Source 是否为 GitHub Actions；`github-pages` 环境保护规则；deploy job 权限是否含 `pages: write` + `id-token: write`；artifact 路径是否为 `frontend/dist-browser` | 修正设置/权限/路径后重跑；不要取消正在进行的部署 |
| Pages 页面 404 / 空白 / 资源加载失败 | 是否在 `/ResumeForge/` 下访问；base 与仓库名/Pages 地址是否一致；`index.html`、`assets/`、`404.html` 是否上传；是否用了自定义域 | 修 base/产物/Pages 设置后重跑；fork 要同步改 base、manifest、SW |
| 直接刷新深链 404（GitHub 默认 404 或白屏） | `404.html` 是否存在且为 `index.html` 副本；是否部署了正确 artifact；是否旧 SW 控制 | 本地按 §5 验证；重新构建上传；用无痕/停用旧 SW 诊断 |
| 部署成功但用户仍看到旧版本 | 版本弹层的 commit vs 部署提交；`browser-version.json`；是否有 waiting 更新提示；旧 SW/浏览器缓存 | 引导「立即更新」或稍后重开；不要引导清站点数据；必要时重新发布修复版 |
| 更新按钮点不了/被阻止 | 是否 dirty/正在保存/保存失败/面试进行中，或其它标签页不安全；是否有 waiting worker；是否离线 | 先保存、结束面试或关闭其它标签页；无 waiting 时先重新打开/检查更新 |
| 离线后首次打开某模块失败 | 该模块 chunk 是否曾被打开过（懒加载 chunk 只在首次请求后进运行时缓存） | 联网打开一次；不要把它当成部署故障 |
| 导出 PDF 报字体加载失败 | `fonts/*` 是否随产物上传；网络是否可用；字体文件名是否与 `pdfFonts.ts` 一致 | 重新部署/联网重试；不会静默换字体 |
| 备份导出/恢复失败 | 见 [使用指南 §7](browser-edition.md) 与 [数据迁移](browser-data-migration.md)；恢复只认 `source_edition:"lite"` 单库包；若浏览器残留旧多数据集记录，导出的包会被自己的恢复拒绝（桌面版仍可导入） | 按提示处理；不要手工改 ZIP；旧遗留包可回桌面版导入 |
| 页面能打开但数据/备份不可用 | 是否换了 origin（路径/端口/协议变化导致 IndexedDB 不在同一源）；是否无痕；存储是否被禁 | 见使用指南；路径变化会被视为新源，旧数据不可见 |
| 安装入口不出现 | 是否 Chromium 系且满足安装条件；manifest 与图标是否 200；是否触发 `beforeinstallprompt` | Safari/部分浏览器需手动「添加到主屏幕」；不承诺所有浏览器都有安装提示 |

排查命令（GitHub CLI）：

~~~powershell
gh run list --workflow pages.yml --limit 10
gh run view <run-id> --log-failed
gh run rerun <run-id>
gh workflow run pages.yml -f reason="diagnose stale metadata"
gh api repos/<owner>/<repo>/pages
gh api repos/<owner>/<repo>/releases/latest --jq .tag_name
~~~

不要做：取消/强杀正在进行的 Pages 部署；未经评审手工替换 Pages 产物；把 API Key/邮箱凭据加成 Actions Secret 给静态站点用；在构建日志打印用户数据或密钥；为绕过校验删测试、删冒烟步骤或放松门禁。

## 9. 发布与变更检查清单

- [ ] `pages.yml` 仍为：三个触发（push main / release.published / workflow_dispatch）、workflow 级仅 `contents: read`、build job `contents: read` + `pages: write`、deploy job `pages: write` + `id-token: write`、`concurrency: pages` + `cancel-in-progress: false`、`timeout-minutes: 60`、官方 Actions 锁 SHA；无额外 Secret。
- [ ] 校验链完整：`pnpm run test`、`format:check`、`lint`、`typecheck`、桌面 `build`、parity `--check`、浏览器 `build:browser`、产物静态校验、Chromium 业务冒烟，全部通过。
- [ ] 构建产物满足 §4.1 与 §6 清单；`sw.js` 预缓存只含入口外壳与启动资源，不含懒加载 chunk / `fonts/*` / `ocr/*` / `resume_forge.db` / `/api`。
- [ ] `browser-version.json` 字段符合 §4.2；`latestDesktopRelease` 与摘要合理或优雅为空。
- [ ] 文档同步：`docs/browser-*.md`、`docs/doc-registry.json`、`docs/README.md`（由 `--write-index` 生成）、`docs/browser-lite-parity.json` 与 CHANGELOG 按改动更新；`check_docs_pii.py`、`check_docs_registry.py --check-index`、`backend/tests/test_docs_registry.py`、`test_docs_pii_guard.py`、`test_browser_lite_sync.py` 与 `test_assistant_docs.py` 通过。
- [ ] 部署后：核对线上 `browser/browser-version.json` 的 `commit` 为本次 main HEAD；访问首页、七个模块、已移除路径说明页、深链刷新、离线重开、备份导出与覆盖恢复（仅轻量版备份）。线上实测记录进交付台账与报告。
- [ ] 回滚演练（revert + 自动重建，或重跑旧运行）与真实模型 provider 的 CORS/限流/计费、真机安装/存储回收/打印仍属人工验证边界，未执行时如实写「未执行」。

## 10. 验证状态、证据与校准项

- **已落地并有自动化守卫**：`pages.yml` 的构建-校验-冒烟-部署链路；`browserEditionPlugin` 入口隔离与产物生成；`build-browser-sw.mjs`（含 `build-browser-sw.test.mjs` 对预缓存分类、产品校验、模板注入的测试）；`build-browser-version.mjs`（含 `build-browser-version.test.mjs`）；`scripts/update_browser_lite_parity.py --check` 与 `backend/tests/test_browser_lite_sync.py`；`scripts/browser-pages-smoke.mjs` 在 Pages 工作流部署前运行。
- **仅在本地/交付台账验证**：完整 Playwright 五项目 E2E（`pnpm run test:browser`）不在 Pages 工作流中，需本地按 §6 运行并在交付报告记录结果；线上部署后的深链、404、SW 离线、备份导出/恢复与 `browser-version.json` 核对记录见交付台账与最终交付报告（本文不写死 run 号、测试数与截图目录）。
- **需人工验证的边界**：iOS/Android 真机上的安装、存储回收、后台回收、下载与打印；真实模型服务的 CORS/限流/计费/超时；不同浏览器的打印分页；浏览器扩展、企业策略、隐私模式与系统清理工具对站点存储的影响。
- **已知校准项 / 待确认**：
  - `pages.yml` 的 git tag 回退是 `git tag --list 'v*' --sort=-v:refname | head -n 1`，不过滤预发布；若 `gh api` 失败且仓库同时存在预发布 tag，可能把预发布当成 `latestDesktopRelease`。需要时应过滤预发布后缀（脚本自身在无 env 覆盖时已区分稳定/预发布）；本轮未改。
  - `workflow_dispatch` 的 `reason` 只写运行摘要，不影响构建内容；不要把它当作部署参数。
  - 冒烟脚本使用设置页旧深链 `settings?tab=全量备份` 打开数据管理分区（由设置页归一到 `data`），属兼容路径，不是独立分区。
  - `browser/empty-v7.db` 与契约字段（96 张表、`0042_job_queue_only`、epoch 2、format 7）变化时必须同步重新生成并更新本文与 [数据迁移](browser-data-migration.md)。
