# 简历通轻量版（浏览器版）架构与接口约定

> 本文是 ResumeForge Lite（`frontend/src/browser/`）的现役架构说明：七个模块的路由与外壳、本地数据与并发安全、备份与覆盖恢复、AI、构建与 PWA。功能矩阵与裁剪清单见 [browser-feature-matrix.md](browser-feature-matrix.md)，数据兼容规则见 [browser-data-migration.md](browser-data-migration.md)，部署见 [browser-pages-deployment.md](browser-pages-deployment.md)，面向使用者的说明见 [browser-edition.md](browser-edition.md)。目录树与页面归属以下面「目录与职责」为准；`docs/browser-lite-parity.json` 登记桌面↔Lite 的功能映射与同步守卫。

## 目标与边界

- 浏览器版是一个独立构建口味（`vite build --mode browser` 或 `VITE_BROWSER_MODE=1`，产物 `frontend/dist-browser/`，base 固定 `/ResumeForge/`），不改变桌面构建与 `VITE_DEMO_MODE` 只读演示构建。
- 纯静态 PWA：没有后端、没有账号、没有云同步。数据只保存在当前浏览器的 IndexedDB 里——一份与桌面 2.6.6 同构的 SQLite（`resume_forge.db`，schema revision `0042_job_queue_only`、epoch 2）与可能的附件字节。
- **单数据集**：逻辑上只有一份「主数据」（`FALLBACK_DATABASE_ID = "main"`）。启动时 `DatasetStore.init()` 总是优先选择这份规范记录；旧版本遗留的额外数据集记录仍留在 IndexedDB 里但**不加载、界面不展示、也不会被清理**。
- 产品范围只有七个一级模块：首页 `/`、岗位广场 `/jobs`、简历中心 `/resumes`（含制作台 `/resumes/edit`、`/resumes/preview`）、我的资料 `/profile`、模拟面试 `/interview`、AI 协作 `/ai`、设置 `/settings`。其余路径一律进入 `OnlyDesktopPage`（「该功能已移至桌面完整版」）。
- 界面面向 `ResumeForge Lite / 简历通轻量版`：复用桌面 `AppShellScaffold` 作为外壳骨架，但路由、导航、页面与弹层是 Lite 自己的实现（`v3/`）。不把原型 HTML、iframe、截图或写死数据带进实现。

## 路由与外壳

路由集中在 `frontend/src/browser/BrowserApp.tsx`（`createBrowserRouter` + `basename`）：

| 路径 | 组件 | 说明 |
| --- | --- | --- |
| `/` | `v3/pages/home/HomePage` | 首页 |
| `/jobs` | `v3/pages/jobs/JobsPage` → `JobsView variant="jobs"` | 岗位广场 |
| `/resumes` | `v3/pages/resumes/ResumesPage` | 简历中心（封面墙） |
| `/resumes/edit`、`/resumes/preview` | `v3/pages/resumes/ResumeWorkbenchPage` | 制作台；外层 `V3Standalone` 提供最小上下文（无侧栏） |
| `/profile` | `v3/pages/profile/ProfilePage` | 我的资料 |
| `/interview` | `v3/pages/interview/InterviewPage` | 模拟面试（`?tab=session|bank|review`） |
| `/ai` | `v3/pages/ai/AiPage` | AI 协作 |
| `/settings` | `v3/pages/settings/SettingsPage` | 设置（`?tab=appearance|ai|data|storage|reminder|app|about|desktop`） |
| `*` | `v3/pages/only/OnlyDesktopPage` | 已移除模块或未知路径：统一说明 + 返回首页 + 下载桌面版 |

- 导航单一来源：`v3/shell/nav.ts` 的 `NAV` 固定七项（顺序：首页、岗位广场、简历中心、我的资料、模拟面试，下半区 AI 协作、设置）；`DESKTOP_ONLY` 为空，Lite 不再渲染逐模块「仅桌面版」占位。页面名称复用 v3 文案表；`useBrowserPlatform()` 提供数据与平台能力。
- 路由级懒加载：八个页面组件（首页、岗位广场、简历中心、制作台、我的资料、模拟面试、AI 协作、设置）全部用 `React.lazy` 拆成独立 chunk，首屏只加载外壳与当前路由；`pdf-lib`/`fontkit`/`pdfjs` 随制作台 chunk、AI 运行器随 `/ai` chunk，未打开对应路由不会下载。懒加载 chunk 不进 Service Worker 预缓存，首次请求时由运行时缓存保存。
- 外壳：`V3Shell` 组装 `AppShellScaffold`（侧栏/移动抽屉/唯一主滚动区 `.app-content`，`data-testid=scroll-container`），挂载 `V3Header`（版本徽标 → 版本说明弹层、保存状态、明暗切换、设置入口）、离线横幅、`UpdatePrompt`、保存失败横幅，以及 `V3Overlays` 的弹层：首次说明 `start`、模型配置 `model`、安装说明 `install`、桌面版 `desktop`、版本说明 `version`、快捷键 `shortcuts`。
- 首次使用说明：读取浏览器偏好 `onboardingAcknowledgedAt`；为空时弹出 `StartModal`（无需注册、数据仅在本机、记得定期导出备份的警示与勾选确认），确认后写入时间戳。保存失败时横幅提供「重新加载已保存数据」（`platform.db.reload()`）。
- 主题：外观三选一（浅色 / 深色 / 跟随系统）存 `localStorage` 的 `rf.theme`，页头按钮在浅/深之间切换；主题色 `rf.accent`；语言 `rf.locale`（zh-CN / en-US，切换后整页重载）。不请求任何后端设置接口。
- 两套文案并存：Lite 页面使用 `src/i18n/messages/browser/v3/browserV3Lite*.ts`（中文 `V3`，英文合并进同一 `V3` 表）；旧的 `browser/*` 命名空间仍被旧 `features/**` 页面引用，但那些页面不在路由中。

## 目录与职责

```text
frontend/src/browser/
  main.tsx / BrowserApp.tsx      # 浏览器入口与路由表（仅 9 条 + 通配）
  start.tsx                      # 样式入口（v3/styles/index.css）
  v3/
    shell/                       # V3Shell、V3Standalone、V3Header、V3Overlays（首次说明/模型/安装/版本/快捷键）、nav.ts
    pages/home|jobs|resumes|profile|interview|ai|settings   # 七个模块的 Lite 页面与仓储
    pages/only/OnlyDesktopPage.tsx                          # 已移除模块说明页
    pages/resumes/               # 三栏制作台：WorkbenchParams/Content/Track/Sheets、paperBlocks、workbenchDoc/Ops/Checks/Source/Store、useWorkbench(Data)、ConflictModal、ResumeCanvas
    pages/interview/             # LiteSessionTab/Room/Report、LiteBankTab/Practice/GenModal、LiteReviewTab/Form/NewModal、liteSessionRepo/liteBankRepo/liteReviewRepo/liteRoomDraft
    pages/ai/                    # AiPage、LiteAiRunnerModal/TaskSetupModal/ResultModal、LiteJobBatchPanel/BatchSetup、liteBatchRepo、liteAiTaskLog
    pages/settings/              # SettingsPage、AppearanceTab、StorageTab、LiteSections（AI/数据/备份提醒/应用/关于/桌面推荐）、LiteRestoreModal
    styles/                      # 原型样式表（index.css 入口）+ lite.css + lite-responsive.css
  lite/pdf/                      # resumePdf（精确 PDF）、pdfFonts（内嵌字体计划）、ExactPdfPreview、printPdf、pdfText、resumePdf.test
  core/                          # 不依赖 React 的数据与安全内核
    idb.ts / model.ts / datasetStore.ts / datasetStoreSupport.ts   # IndexedDB 布局、数据集、附件、偏好、密钥
    database.ts / dbGeneration.ts / datasetAssets.ts / datasetPersist.ts  # 单队列事务、自动保存、代际与附件修订号
    migrations.ts                # 浏览器数据版本迁移（BROWSER_DATA_VERSION）
    importOverwrite.ts           # Lite 覆盖恢复（先预览后单事务覆盖）
    importStore.ts               # 旧版导入流水线（仅遗留测试/旧路径使用）
    backup/                      # archive 预检、manifest、single/collection 解析、inspect、export、sanitize、validateDb
    ai/                          # 配置、同意、prompt、解析（含 parsingLite）、直连 transport、历史
    storage.ts / pwa.ts / version.ts / errors.ts / hash.ts / sqlite.ts
  platform/                      # contracts.ts（端口接口）、impl.ts（装配）、backupService.ts、context.tsx
  domain/                        # 纯函数：resumeDocument（文档模型与 AI 文本）、profileEntries、aiContext
  ui/                            # 错误文案映射、下载、格式化
  generated/desktopContract.json # 由后端生成的 schema/目录契约（表、资料分区、限额、版本）
  features/、v3/pages/{local,tracker,materials,trash,favorites,search}/、v3/pages/settings/{Backup*,DatasetsTab,AutoBackupTab,RecoveryTab,VersionTab}.tsx
                                 # 历史遗留：旧版功能页面、设置分区与旧 AI 面板，未挂到路由，仅部分仍被单测引用
frontend/tests/browser/          # Lite E2E（lite.spec.ts、rework-r01-r03.spec.ts、rework-r04-r14.spec.ts）；历史 spec 在 browser-legacy/
```

## 平台接口（`platform/contracts.ts`）

页面组件不得直接 import IndexedDB、SQLite 或备份实现；只通过 `useBrowserPlatform()` 与各页 `repository.ts` 访问。`platform` 仍暴露完整的端口集合，但 Lite 只使用了其中一部分：

- `platform.db`：`all/get/run/mutate/reload`。读操作等待在途写入；`mutate(tx => …)` 在单一 SQLite 事务内执行，提交后整库字节写回 IndexedDB；SQL 或存储失败会回滚内存连接到最后一次持久化字节，发出 `saveStatus=error` 并抛出带 `code` 的 `BrowserError`。写操作应通过一次 `mutate` 原子完成。
- 并发安全（多标签页）：每次持久化保存都会推进该库的**代际令牌** `dbGeneration.<datasetId>`（`dbGeneration.ts`），写入附件推进 `assetRevision`；`BrowserDatabase` 在事务开始前对比内存中记录的代际与 IndexedDB 中的持久值，不一致抛 `storage.concurrentWrite` 并回滚，避免第二个标签页基于旧快照覆盖第一个标签页的修改。
- `platform.backup`（`backupService.ts`）：`exportAll()` 导出全量单包并记录备份历史；`inspect(bytes)` 只读校验并返回预览，同时把**当前代际与附件修订号**绑定为 `restoreToken`；`restoreOverwrite(bytes, fileName, token)` 重新校验后调用 `overwriteActiveFromPrepared()` 覆盖；`history()` 返回备份历史元数据。
- `platform.storage`：`getStatus/requestPersist/refreshEstimate`（`navigator.storage.persist/estimate`）。
- `platform.prefs`：浏览器级非敏感偏好（首次说明确认、AI 模式、备份提醒周期、制作台草稿等）。
- `platform.ai`：配置、记住/删除密钥、同意、构造提示词、解析、直连运行、连接测试、历史（详见 [browser-ai.md](browser-ai.md)）。
- `platform.pwa` / `platform.version`：更新检测与安全激活、离线/安装状态、静态版本 metadata。
- 仍保留在实现里但 **Lite 界面未使用** 的端口：`platform.datasets`（多数据集管理）、`platform.recovery`（恢复点）、`platform.autoBackup`（自动文件备份）、`platform.files`（附件页）。轻量版启动时**不会**调用自动备份管理器的 `initialize()`，即使同一浏览器旧版本留下「已启用自动备份」的偏好与文件句柄，也不会在后台写文件或生成恢复点；轻量版没有入口可以开启或修改它。

## 数据与备份约定

- IndexedDB：库 `resumeforge-browser` 版本 1，9 个 object store：`datasets`、`assets`、`globals`、`extras`、`prefs`、`secrets`、`recovery`、`backupHistory`、`handles`。Lite 正常只写 `datasets/assets/globals/extras/prefs/secrets/backupHistory`。
- 空工作区来自构建产物里的 `browser/empty-v7.db`（由后端契约生成的空库）。首次进入写入 `datasets` 的 `main` 记录并设为活动库，不导入任何示例数据。
- 数据库通过官方 `@sqlite.org/sqlite-wasm` 加载（启用 FTS5）；载入前把文件头的 WAL 版本字节归一为 rollback，其余字节不动；导出时由 SQLite 生成一致快照。
- 数据版本 `BROWSER_DATA_VERSION` 与桌面 schema 无关：启动时 `migrateAll()` 逐条校验版本，高于当前版本以 `storage.futureVersion` 拒绝打开；低于当前版本先尝试写入迁移前快照到 `recovery`，再迁移，失败抛 `storage.migrationFailed`。Lite 界面不读取也不展示 `recovery` 里的内容。
- 导出：正常只有一份「主数据」时，导出是一个 `type: "dataset"` 的单库单包 ZIP（`manifest.json` + `resume_forge.db` + 附件 + 全局成员 + 未知成员），`api_key_included:false`，并带 Lite 来源标记 `source_edition:"lite"`、`source_contract:1`（桌面导入忽略未知键）。默认文件名 `resumeforge-browser-backup-<UTC 时间戳>.zip`。格式分级与桌面同源（有服务配置→7，有字体→6，有模型配置→5，多库→2，否则 1；不产出 3）。**边界**：`buildOnly()` 按 `store.listDatasets()` 遍历，若旧版留下额外数据集记录会一并写进包里成为多数据集单包（桌面仍可导入，Lite 自己的覆盖恢复会因单库约束拒绝，见 [browser-data-migration.md](browser-data-migration.md) §9）。
- 凭据：导出与导入都执行桌面同源剥离（清空 `llm_config_record.api_key`、`app_setting` 裸密钥行与 `llm_config` 的 key、`global_llm.json`/`global_services.json` 密钥字段、删除 `mail_credential` 并把邮箱账户置为 `reauth_required`），导出时使用 `secure_delete`+`VACUUM` 并扫描残留，发现即失败。浏览器 AI 密钥只在 `secrets`，不进数据库、备份、日志或 SW 缓存。
- 未知 manifest 字段、未知 ZIP 成员与不认识的记录/表原样保留，重导出时写回（冲突时改用 `browser-extras/` 命名空间）。
- 覆盖恢复（`overwriteActiveFromPrepared`）：只接受单库包（`shape==="single"` 且 `datasets.length===1`）且 `sourceEdition==="lite"`；调用方必须传入预览时捕获的 `RestoreExpectation`（代际 + 附件修订号）。校验、清理旧库与写入新库全部在同一个 IndexedDB `readwrite` 事务（`datasets/assets/extras/globals/prefs`）里完成；代际或附件修订号不匹配立即抛 `storage.concurrentWrite` 中止，事务不落盘。它**永远不会创建第二个数据集或隐藏的恢复点**。

## AI 约定

- Lite 页面呈现 8 类任务：招聘信息识别 `job_extract`、岗位需求解读 `jd_analysis`、匹配度分析 `job_match`、岗位横向对比（批次表 `liteBatchRepo` + `job_match` 结果复用）、生成题库 `interview_prep`、文字模拟面试 `interview_turn`、作答批改 `answer_grade`、面试复盘 `interview_review`。`core/ai` 仍保留 `resume_generate` / `resume_polish` 的协议定义与解析用于兼容旧历史，但 Lite 没有入口。
- 两种模式：手动 Prompt（复制提示词 → 粘贴模型 JSON → 校验解析）与 API 直连（OpenAI Chat Completions / Anthropic Messages）。首次直连或数据范围变化弹「发送前确认」并记录同意（绑定 `providerKey` 与 scopes）；离线时直连返回 `ai.offline` 并提示，**不会自动切换**到手动模式。
- 密钥默认只在内存；勾选记住才写入 `secrets`。AI 历史写入当前数据库 `app_setting`（`browser.ai.history`），成功即保存；失败/取消只向 `localStorage`（`rf.lite.ai.tasklog.v1`，最多 80 条）写不含正文的元数据。详见 [browser-ai.md](browser-ai.md)。

## 简历 PDF 约定（`lite/pdf/`）

- 制作台的「预览 PDF」与「下载 PDF」共用 `buildResumePdf()`，预览展示的就是最终 PDF 的实际页面；「系统打印」走 `printPdfBlob()`（移动端新标签打开）。
- 导出使用可再分发的开源字体替代系统字体：黑体类 → Noto Sans SC（`NotoSansSC-Regular.ttf`），宋体类 → Noto Serif SC（`NotoSerifSC-Regular.otf`），楷体类 → LXGW WenKai Lite（`LXGWWenKaiLite-Regular.ttf`，缺字时按需回退 Noto Sans SC），西文衬线 → Tinos（`Tinos-Regular.ttf`），均为 SIL OFL 1.1。字体文件位于 `public/fonts/`，按需 fetch、用 fontkit 做子集嵌入；加载失败抛 `PdfFontLoadError` 并提示重试，不静默换字体。

## 构建、PWA 与更新

- `vite.config.ts` 的 `browserEditionPlugin` 只在 browser 模式生效：把 `index.html` 入口替换为 `/src/browser/main.tsx`（桌面入口不再含浏览器分支），注入 manifest/图标，构建后写入 `browser/browser-version.json`、版本化 `sw.js`、`version.json`（`flavor:"browser"`），并把 `index.html` 复制为 `404.html`。
- Service Worker（`frontend/scripts/browser-sw.template.js` + `build-browser-sw.mjs`）：`collectPrecacheFiles()` 只收三类资源进预缓存——`index.html`、`index.html` 实际引用的 `assets/*`（入口脚本/样式/模块预加载）、以及启动所需的 `*.wasm` 与 `assets/sqlite3*.js`；另加 `browser/browser-version.json`、`browser/manifest.webmanifest`、`browser/empty-v7.db` 与图标。`sw.js`、`404.html`、`version.json`、`*.map` 永不入预缓存。其它路由 chunk 与 `ocr/*`（js/wasm/gz）由 fetch 处理器的运行时缓存（cache-first，命中后写入）在首次请求时缓存；`public/fonts/` 复制到 `fonts/*` 的 PDF 字体不在预缓存名单、也不在运行时缓存的静态资源名单里，仅由浏览器按需 fetch 与其 HTTP 缓存处理。缓存名带 `browserVersion` 与 `commit`；路径含 `api/auth/token/secret/backup/export/upload` 等段的请求一律不经 Cache Storage。
- 更新：新 SW 停在 waiting，`UpdatePrompt` 提示；`updateBlocked = dirty || saving || error || 面试进行中`（再叠加其它标签页状态）时阻止「立即更新」，不发 `SKIP_WAITING`；状态干净后发送并等接管重载，超时报切换失败。
- 版本 metadata（`browser/browser-version.json`）由 `frontend/scripts/build-browser-version.mjs` 生成：`browserVersion`、`commit`、`builtAt`、`latestDesktopRelease`、`minDataFormat`、`minDesktopVersion`、整理后的变更摘要等，界面在版本说明弹层与设置里展示。

## 测试与验证

- 单元：`frontend/src/browser/**/*.test.*`（Vitest；SQLite 用 node 环境，IndexedDB 用 `fake-indexeddb`）。数据内核覆盖 `core/backup/{liteProvenance,credentials,formats,roundtrip,archive.safety,manifest.validation,assets.globals.validation}`、`core/{importOverwrite,importOverwrite.concurrency,database.cas,database.persistence,migrations,storage,pwa,version}`；Lite 页面与仓储覆盖 `v3/pages/**`（AI 批次、面试轮次/草稿/题库关联/复盘、岗位文本解析）、`lite/pdf/resumePdf` 等。
- E2E：`frontend/tests/browser/lite.spec.ts`、`rework-r01-r03.spec.ts`、`rework-r04-r14.spec.ts`，Playwright 五项目矩阵（`playwright.browser.config.ts`），针对真实 `dist-browser/` 构建产物。
- 同步守卫：`docs/browser-lite-parity.json` 登记 10 个功能域的桌面指纹、浏览器代码 glob、测试 glob 与被移除的桌面路由理由；`python scripts/update_browser_lite_parity.py --check` 与 `backend/tests/test_browser_lite_sync.py` 校验，CI 的 Pages 工作流在构建前运行它，并在部署前跑 Chromium 业务冒烟。
- 不把移动端 viewport 仿真写成真机结论；真实 provider、真机存储回收与打印分页需人工验证（见 [browser-edition.md `12`](browser-edition.md)）。
