# 浏览器预览版架构与接口约定

> **2026-12-29 v3 原型还原改造（本轮）**：浏览器界面切换到 `frontend/src/browser/v3/`——外壳继续复用 `AppShellScaffold`，但页头/导航/页面/弹层按已确认的第二轮原型重建；`frontend/src/browser/v3/styles/` 原样引入原型样式表（位于 `index.css` 等价的浏览器专用样式入口 `v3/styles/index.css`，由 `start.tsx` 引用，桌面构建不含）。路由仍用 `createBrowserRouter` + basename，工作台/预览为整屏路由 `/resumes/edit`、`/resumes/preview`（外层 `V3Standalone` 提供最小上下文），其余页面在 `V3Shell` 的 `.sheet` 内渲染。页面通过 `useBrowserPlatform()` 与各 `features/*/repository.ts`（或 `platform.db` 的 all/get/mutate）读取真实 SQLite；新增本地页面：`/knowledge`（`knowledge_entry`，category=note）、`/research`（`company_research_run`，status=`manual` 明确标注手动笔记）、`/analytics`（由 `application_track` 实时聚合）、`/claims` 与 `/claims/drill`（`claim_record`，人工核对状态）、`/resumes/external`（粘贴文本/TXT/MD/JSON 草稿，创建新简历后进入制作台）、`/favorites`、`/trash`；仅 `/apply`、`/webform`、`/mail`、`/assistant`、`/skills` 仍为“仅桌面版”说明页（`v3/pages/only/OnlyDesktopPage.tsx`）。简历制作台：`workbenchTypes/Doc/Checks/Source/Store/Export/paperBlocks/ResumeCanvas/WorkbenchParams/WorkbenchContent/WorkbenchSheets/ConflictModal/LegacyResumeEditor/useWorkbenchData/useWorkbench/ResumeWorkbenchPage`；样式/照片/目标公司存 `resume_record.format_config`（`{schema:"browser-v3", style, company, photo?}`），版本快照写 `resume_version`（每次保存追加，不静默裁剪）；保存为乐观并发（读取时记录 revision，`UPDATE ... WHERE revision=?` 且校验 `changes=1`，冲突抛 `SaveConflictError`），并按数据集在 `platform.prefs` 写入 `resume.draft.<datasetId>.<resumeId|new-jobId>` 可恢复草稿；行内格式保存为文本项的可选 `runs`（未知字段，桌面忽略、文本不丢）。跨标签：`BrowserDatabase.mutate` 事务前对比 `DatasetStore` 持久化的 `dbGeneration.<datasetId>` 令牌，不一致抛 `storage.concurrentWrite` 并回滚。v3 文案集中在 `src/i18n/messages/browser/v3/browserV3.ts`（中文 `V3_ZH`）与 `browserV3En.ts`（英文词条），随 `i18n/messages/**` 排除于中文棘轮之外；页面仍使用 `V3.*` 键，切到 English 时按 `localStorage["rf.locale"] === "en-US"` 将英文词条合并进 `V3`，并在外观页切换语言时通过整页重载刷新模块级导航/页签映射。当前英文覆盖外壳、设置、外观页及约 339 条公共词条，业务页面仍有未翻译中文，属于部分本地化。旧 `frontend/src/browser/features/**` 页面与 `core`/`platform` 内核保留；`frontend/tests/browser/*.spec.ts` 已迁移到 v3 界面，`.github/workflows/pages.yml` 在上传 Pages 产物前运行最小 Chromium 业务冒烟（启动、制作台保存重载、手机滚动、备份下载）。

> 下文为 2026-12-29 早先“界面融合返工”轮次的历史记录（界面已被本轮 v3 取代，数据内核、备份与 PWA 约定继续有效）。

> 本文是 ResumeForge 浏览器版（PWA）的现役架构说明与跨模块接口冻结文档。功能矩阵与裁剪清单见 [browser-feature-matrix.md](browser-feature-matrix.md)，数据迁移规则见 [browser-data-migration.md](browser-data-migration.md)，部署与回滚见 [browser-pages-deployment.md](browser-pages-deployment.md)。
>
> **2026-12-29 界面融合返工校准**：本轮起点 commit `f5d9687d`（工作区干净），线上地址 <https://magicapple123.github.io/ResumeForge/> 保持不变；数据 schema、IndexedDB 版本、备份格式与内容、站点 origin 均未改动，无新增依赖。本轮只做 UI/布局、共享外壳与主题融合；数据内核与平台接口约定不变。

## 目标与边界

- 浏览器版是一个独立构建口味（`VITE_BROWSER_MODE=1`，构建产物 `frontend/dist-browser/`，base 固定 `/ResumeForge/`），不改变桌面构建与 `VITE_DEMO_MODE` 只读演示快照。
- 数据只保存在当前浏览器：IndexedDB 持久化真实的桌面同构 SQLite（`resume_forge.db`）与附件字节；首发无账号、无云同步。
- 业务数据写回与桌面 2.6.6 完全一致的 schema（revision `0042_job_queue_only`、epoch 2、备份格式 7），桌面不认识的记录与表原样保留。
- 不新增后端运行时依赖；Pages 上只有版本化静态资源和 PWA Service Worker。
- 界面不再自造浏览器品牌与外壳：品牌区、侧栏、页头、移动抽屉、主题、首页展示组件复用桌面实现；浏览器只注入本地数据适配器、额外导航项与仅桌面入口说明。

## 共享外壳、导航与主题（本轮新增/改动）

| 文件 | 职责 |
| --- | --- |
| `frontend/src/features/shell/AppShellScaffold.tsx` | 桌面与浏览器共用的展示型外壳：`ThemeLogo` 品牌区、`Sider`/`Menu`、`Header`、移动抽屉 `MobileNavigation`、路由可访问性，以及唯一主滚动区 `.app-content`（浏览器 `data-testid=scroll-container`）。桌面 `AppShell` 也已改为使用它，原有测试通过。 |
| `frontend/src/features/shell/shellNavigation.tsx` | 共享菜单项构建 `buildShellMenuItems`：旧版桌面与浏览器各自拼菜单的逻辑收敛到一处；`desktopOnly` 项渲染“仅桌面版”标签并写入可访问名称。 |
| `frontend/src/features/shell/AppHeaderActions.tsx` | 抽出 `HeaderActionsView`，供桌面与浏览器分别注入页头动作。 |
| `frontend/src/browser/ui/BrowserShell.tsx` | 用 `AppShellScaffold` + 与桌面相同的 `useResponsiveShell`/`useSiderCollapse` 组装浏览器外壳；负责路由切换重置滚动、选中导航自动滚入视野、移动端回顶按钮、首次说明/使用指南与版本抽屉接线。 |
| `frontend/src/browser/ui/browserNavigation.ts` | 导航单一来源：以桌面 `NAVIGATION_ITEMS` 为基准，19 个入口保持桌面顺序，再追加浏览器额外项 `AI 协作`（`/ai`）与 `搜索`（`/search`）；定义 9 个仅桌面入口、选中项与页面标题解析。 |
| `frontend/src/browser/ui/BrowserHeaderActions.tsx` | 通过 `HeaderActionsView` 注入主题切换、数据集下拉、保存状态、预览版版本徽标、语言切换、安装、桌面版下载、GitHub 与移动端回顶按钮。 |
| `frontend/src/browser/ui/UnavailablePage.tsx` | 仅桌面入口与裁剪子路由的说明页，页头使用桌面标题 + “仅桌面版”标签；逐路由给出用途、具体依赖、替代入口、数据保留说明、桌面版下载与返回首页。 |
| `frontend/src/browser/ui/BrowserGuideModal.tsx` | 首次使用说明与可重开的“使用指南”，从共享外壳全局弹出（任何深链首次进入都可见），含桌面版下载按钮，移动端内容可滚动；侧栏/移动抽屉的“使用指南”可再次打开。 |
| `frontend/src/features/theme/ThemeProvider.tsx` / `themeStore.ts` | 浏览器复用桌面 `ThemeProvider`、`ThemeSwitch`、`ThemeLogo`、`appTheme`/`darkTheme` 与 `--rf-*` token；`hydrateFromServer=false` 且 `configureThemePersistence(null)`，只读写 `localStorage` 的 `rf.theme`，不请求 `/api/settings/global`；`syncFavicon` 从现有图标链接推导部署子路径。 |
| `frontend/src/browser/start.tsx` | 浏览器入口复用桌面 `ThemeProvider` 与完整 `index.css` 设计系统；仅追加浏览器适配样式。 |
| `frontend/src/pages/home/*`、`frontend/src/features/activation/FirstDeliveryPanel.tsx`、`frontend/src/features/tracker/CalendarMonth.tsx` | 首页展示组件从桌面页面抽出/复用；`CalendarMonth` 为纯展示月历，由桌面提醒卡与浏览器首页共用，浏览器不请求提醒 API。 |
| `frontend/src/browser/features/home/homeData.ts` | 浏览器首页本地适配层：从当前数据集读取统计、提醒、待办、搜索与最近记录；不调用 `/api/*`。 |

**导航与入口约定：**

- 19 个桌面入口的顺序固定为：首页、岗位广场、简历中心、投递台、网申填表、邮件、求职进度、模拟面试、求职助手、设置、我的资料、收藏夹、资料箱、知识库、工作台、公司调研、求职统计、事实台账、回收站；之后追加 AI 协作、搜索。
- 9 个桌面入口标“仅桌面版”：投递台 `/apply`、网申填表 `/webform`、邮件 `/mail`、求职助手 `/assistant`、知识库 `/knowledge`、工作台 `/skills`、公司调研 `/research`、求职统计 `/analytics`、事实台账 `/claims`。`/favorites` 与 `/trash` 继续重定向到 `/jobs?favorite=1`、`/jobs?view=trash`（浏览器等价能力，不标仅桌面）。
- 桌面隐藏模块逻辑保留；浏览器不读取桌面导航可见性设置，全量展示 21 项。额外项独立追加，不改桌面的 primary/space 顺序。
- 桌面子路由 `/claims/drill`、`/resumes/external` 为裁剪说明页，不出现在侧栏。
- 侧栏品牌区与“使用指南”固定，中间导航列表自身滚动（选中项自动滚入视野）；当前数据集切换位于页头，不在侧栏底部。移动抽屉复用桌面 `MobileNavigation`，选中项自动滚入视野。

**主题约定：** 默认浅色，支持浅色/深色/跟随系统；选择持久化在 `localStorage`（`rf.theme`），`<html data-theme>` 切换，卡片/背景/文字随 `--rf-*` 与 `dark-tokens.css` 变化；浏览器端不读写桌面设置 API。

## 目录与职责

```text
frontend/src/browser/
  platform/contracts.ts      # 公共接口（冻结）：页面与仓储只依赖这里
  platform/context.tsx       # React Context + useBrowserPlatform()
  platform/impl.ts           # 平台装配
  core/                      # 数据与安全内核（本轮未改）
    sqlite.ts                # 官方 SQLite WASM（FTS5），WAL→内存补丁
    idb.ts / model.ts        # IndexedDB 存储布局与模型
    datasetStore.ts          # 数据集、附件、恢复点、偏好、密钥存储
    database.ts              # 单队列事务 + 自动保存 + 失败回滚
    migrations.ts            # 浏览器数据版本迁移（v1→v2，升级前快照）
    importStore.ts           # 先验后写、导入默认新数据集/显式替换
    backup/                  # ZIP 预检、manifest、凭据剥离、导入校验、导出
    ai/                      # AI 配置、同意、prompt、解析、直连、历史
    pwa.ts / version.ts      # Service Worker 客户端、版本 metadata（PWA 工作包）
    autoBackup.ts            # File System Access 自动备份（仅运行时）
  domain/                    # 跨功能纯函数（简历文档、AI 脱敏上下文）
  features/<feature>/        # 各业务垂直切片：repository + page + 组件 + 样式（页面已改为桌面式布局）
  ui/                        # 共享外壳接线、browserNavigation、仅桌面说明页、使用指南、版本抽屉等
  generated/desktopContract.json  # 由后端冻结生成的 schema/目录契约
frontend/src/features/shell/ # 两版共享：AppShellScaffold、shellNavigation、MobileNavigation、AppHeaderActions
frontend/src/features/theme/ # 两版共享：ThemeProvider、ThemeSwitch、ThemeLogo、themeStore、dark-tokens
frontend/src/pages/home/     # 两版共享的首页展示组件（浏览器经 homeData 适配）
```

本轮只改 `browser/ui/**`、`browser/features/**`、`browser/start.tsx`、桌面共享外壳/主题/首页/月历组件与对应 i18n；`platform/contracts.ts`、`browser/core/**`、数据与备份格式未改。`browser-components.css` 只保留适配器、数据表与引导列表等样式；旧的独立浏览器外壳样式、`Re` 品牌、硬编码浅色蓝色已删除。

## 平台接口（`platform/contracts.ts`，冻结）

页面组件**不得**直接 import IndexedDB、SQLite、sql 引擎或备份 ZIP 实现；只通过 `useBrowserPlatform()` 与 `features/*/repository.ts` 访问数据。仓储（非组件模块）可使用 `platform.db` / `platform.files` / `platform.backup` 等接口。

- `platform.db`：`all/get/run/mutate`。读操作等待在途写入；`mutate(tx => ...)` 在单一 SQLite 事务内执行并在提交后自动导出 → 写入 IndexedDB；任何 SQL/存储失败都会回滚内存连接到最后一次持久化字节、发出 `saveStatus=error` 并抛出带 `code` 的错误（`errors.ts`）。写操作应通过一次 `mutate` 原子完成。
- `platform.datasets`：`list/activeId/active/create/rename/remove/activate/refresh/subscribe`。`activate()` 持久化活动指针并重载 DB；`remove()` 先自动做删除前快照（恢复点）再删除；最后一个数据集不可删除。
- `platform.files`：附件字节的增删查；元数据行（`user_file` 等）由功能仓储在 `db.mutate` 中维护。
- `platform.backup`：`inspect(bytes)` 只读完整校验；`import(bytes, options)` 先验后写（`mode:"new"` 默认新建数据集，`mode:"replace"` 仅单数据集包且写入前生成恢复点）；`exportAll()` 导出全量单包格式 7；`history()` 返回外部备份历史。
- `platform.recovery`：列出/恢复为新数据集/下载前一代自动备份文件/删除恢复点；清理只能由用户发起。
- `platform.storage`：`getStatus/requestPersist/refreshEstimate`（`navigator.storage.persist/estimate`）。
- `platform.prefs`：浏览器级偏好（非敏感）。
- `platform.autoBackup`：File System Access 自动写入仅限当前运行时；无能力/未授权/权限失效时由 UI 引导重新选择或手动下载；覆盖前保留上一代备份为恢复点（可下载）。
- `platform.ai`：配置、记住密钥状态/删除、按工作流授权、prompt 构造、结果解析、直连请求、连接测试、历史记录。详见 `core/ai/types.ts`。
- `platform.version` / `platform.pwa`：静态版本 metadata、更新检测与安全激活、离线/安装状态。

## 数据与备份约定

- 本轮未改动数据 schema、IndexedDB 版本（`resumeforge-browser` / v1，`BROWSER_DATA_VERSION=2`）、备份格式（7）或内容规则；以下约定继续有效。
- 空工作区来自 `public/browser/empty-v7.db`（由后端真实迁移生成的空库，含 137 张表、FTS5 与触发器；schema revision `0042_job_queue_only`）。新用户进入空白工作区，不自动导入示例数据。
- 数据库通过官方 `@sqlite.org/sqlite-wasm` 加载（启用 FTS5，桌面备份的 FTS 触发器可正常执行）；桌面快照是 WAL 格式，载入内存前将头部字节 18/19 的 WAL 版本归一为 rollback，其余字节不动，导出时再由 SQLite 生成一致快照。
- 浏览器数据是桌面 schema 的当前版本。导入仅接受 epoch=2、revision=`0042_job_queue_only` 的库；更新/更旧结构都会明确拒绝并给出最低目标桌面版本，不静默降级。
- 支持导入：桌面 `export-all` 的嵌套整包（format 4–7，`type=collection`）与单数据集/带 extras 的单包（format 1–7）。导出：始终为桌面 2.6.6 验证可导入的单包（根 `resume_forge.db` + `datasets/<id>.db` extras + 根资产/数据集作用域资产 + 全局成员），format 按内容分级（7/6/5/2/1），`api_key_included:false`。
- 凭据：导出与导入都执行桌面同源规则——清空 `llm_config_record.api_key`、`app_setting` 裸密钥前缀行与 `llm_config` JSON、`global_llm.json`/`global_services.json` 的密钥字段，删除 `mail_credential` 并把 `mail_account.status` 置为 `reauth_required`；使用 `secure_delete`+`VACUUM` 后扫描残留，发现即失败。浏览器 AI 密钥在独立 `secrets` 存储，不进入 DB、备份、日志或 Service Worker 缓存。
- 未知 manifest 字段、未知 ZIP 成员与桌面暂不支持记录：保留原始清单与字节，重导出时写回（未知成员在冲突时改用 `browser-extras/` 命名空间）；不静默丢弃。

## AI 约定

- 工作流固定五类：`jd_analysis`、`job_match`、`resume_generate`、`resume_polish`、`interview_prep`。
- 直连支持 OpenAI Chat Completions 与 Anthropic Messages 两种协议；地址、模型、协议、密钥由用户填写；连接/CORS/鉴权/限流/超时错误分别给出清晰可操作提示。
- 首次使用每类工作流前展示将发送的资料类型并取得同意；同意记录绑定 `providerKey`（协议+服务商+baseUrl）与 scope 集合；更换服务商/地址或扩大数据范围（例如润色时附加岗位描述）会重新征求同意。
- 发送前对资料脱敏：岗位文本仅岗位字段；简历/我的资料上下文剔除姓名、电话、邮箱、照片、住址等身份与联系方式；不发送任何 API Key 之外的凭据。
- 手动协作离线可用：五类工作流均提供可复制 prompt、明确 JSON 字段结构、粘贴结果解析、校验与人工编辑恢复入口；解析失败不丢原文。
- 批量 AI、流式输出、自动投递/助手/邮件等需要后端编排或浏览器自动化的能力不在首发范围，见功能矩阵。

## 界面与布局约定

- **唯一主滚动区**：`#root` 与 `.app-shell` 是 viewport-height（优先 `100dvh`）并裁剪溢出；`.app-main` 纵向 flex、`overflow: hidden`；`.app-content` 为 `flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior-y: contain; scrollbar-gutter: stable`。桌面与移动端同一结构，浏览器把该区域标为 `data-testid=scroll-container`。
- **移动端**：页头/动作区可换行；底部保留 safe-area 内边距；滚动超过 240px 显示“回到顶部”按钮（固定在页头标题行右上，不新增动作行、不改变页头高度）；导航抽屉复用桌面 `MobileNavigation`，可滚动到底并自动滚入当前项。
- **页面布局**：页面标题与侧栏入口名对齐桌面（首页、岗位广场、简历中心、求职进度、模拟面试、我的资料、资料箱、设置；AI 协作与搜索为额外页）；使用桌面 `PageHeader`、Ant Design `Card`/`Table`/`Tag`/`Button` 与 `--rf-*` token。岗位/简历为桌面式工具栏 + Ant Design Table，保留原有 `data-testid` 与能力，并支持 `?job_id=` / `?resume_id=` 深链；投递进度为 `PageHeader` + 统计指标带 + Tabs + 工具栏 + 卡片；设置/我的资料采用桌面设置/资料页风格的左侧目录 + 卡片（设置页所有分区在同一长页，移动端目录为 `Select`）。
- **首页**：复用桌面 `FirstDeliveryPanel`（本地三阶段，第三步适配为“导出并记录投递”）、`StatsCards`（岗位总数/开放中岗位/已生成简历 3 卡）、`RemindersCard`（列表 + 本地 `CalendarMonth` 月历）、`HomeTodoCard`（补全资料/逾期提醒）、`ShortcutsCard`（默认 7 个可用入口，编辑可选全部导航）、`SearchCard`（本地搜索适配，不请求 `/api`）、`LatestCards`（本地最近岗位/简历/投递，深链 `?job_id=`/`?resume_id=`/`?track=`）。首页底部的“浏览器本地数据”辅助卡（沿用桌面首页布局的底部位置）承载备份状态/立即导出/管理备份/首次说明/存储占用/版本信息，不取代桌面首页主要区域。首次使用说明在共享外壳全局弹出，可从侧栏/抽屉“使用指南”重开。
- **仅桌面入口说明页**：统一 `UnavailablePage`，页头使用桌面标题与“仅桌面版”标签；逐路由给出①桌面版用途②浏览器不能用的具体依赖（FastAPI/本地文件/浏览器自动化/邮件同步/助手编排/向量检索等）③浏览器替代入口按钮④“数据会原样保留，不删不改”⑤桌面正式版下载按钮（`desktopReleaseUrl` / releases 页面）⑥返回首页。11 个裁剪路由为 `/apply`、`/webform`、`/mail`、`/assistant`、`/knowledge`、`/skills`、`/research`、`/analytics`、`/claims`、`/claims/drill`、`/resumes/external`。
- **主题**：复用桌面 `ThemeProvider`/`ThemeSwitch`/`ThemeLogo`、`appTheme`/`darkTheme`、`--rf-*` 与 `dark-tokens.css`；默认浅色，支持浅色/深色/跟随系统并持久化；不请求 `/api/settings/global`。

## PWA 与更新

- `public/browser/manifest.webmanifest` 与图标作用域固定在 `/ResumeForge/`；Service Worker 仅缓存版本化静态 app shell（HTML、JS、CSS、WASM、图标、版本 JSON），不缓存 `/api`、个人数据、备份包、AI 响应或第三方资源。
- 新 SW 安装后停在 waiting；应用提示“立即更新/稍后”。有未保存编辑时先阻止强制替换并引导保存/等待；用户确认且保存完成后才发送 `SKIP_WAITING` 并刷新。
- 版本 metadata 由构建脚本生成静态 `browser-version.json`（包含浏览器构建版本、main commit、构建时间、最新桌面 Release、未发布/相对 Release 的整理摘要、最低数据格式与最低桌面版本）；release.published 触发重建，代码仍取 main。
- 本轮未改 PWA/版本脚本或缓存白名单；主题切换不改变 SW 缓存内容。

## 测试与验证

- 单元：`src/browser/**/*.test.ts(x)` 使用 Vitest；SQLite 相关测试使用 `@vitest-environment node`，IndexedDB 使用 `fake-indexeddb`；共享外壳/主题/首页测试位于 `src/features/shell`、`src/features/theme`、`src/pages/home`。
- 端到端：`frontend/tests/browser/`（Playwright）；Chromium/Firefox/WebKit 桌面项目与 Android/iPhone 仿真项目；真实构建产物通过 `vite preview` 或静态服务器加载。本轮新增 `scrolling.spec.ts`、`navigation-shell.spec.ts`、`home-shared.spec.ts`（在 `chromium-desktop` 与 `android-chrome` 运行，其余项目按门控跳过）。
- 本轮已实测（截至文档更新时）：导航单测 4 项；lead-owned 定向单测 27 files / 206 tests；首页单测 3 项；`scrolling.spec.ts` 6 passed / 6 skipped；`navigation-shell.spec.ts` 4 passed / 4 skipped；`home-shared.spec.ts` 4 passed / 4 skipped；pages-ops 99 tests；pages-library 72 tests；`cjkRatchet` 19 passed / 1 skipped。滚动实测：桌面 1366×768 滚轮后 `scrollTop` 265/339；手机 390×844 真实 CDP 触摸滑动 385/441；844×390 可滚动；设置/资料末尾 CTA 可达。
- 最终全量单测：1303 个测试文件全部通过；10402 passed / 1 skipped / 0 failed（耗时 1257.07s；日志 unit-final-clean2.log，代码冻结后独占运行）；最终全量 E2E：155 用例 = 47 passed / 108 skipped / 0 failed（日志 e2e-final-verified3.log；截图 shots/e2e-final-verified3/ 73 张）；静态检查（build/format/lint/typecheck/audit 等）：全部通过：format:check、lint（0 errors，128 warnings）、typecheck、桌面 build、build:browser、pnpm audit（无已知漏洞）、结构守卫 17 passed、docs registry/PII；最终提交：实现 be0b7252、测试 391b178e，文档提交为 main HEAD；Pages 部署 run见最终交付报告与 pages-live/pages-live-report.json；线上版本：部署后 browser/browser-version.json（commit 为本次 main HEAD）；线上实测：pages-live/pages-live-report.json 与最终交付报告（部署后实测）。以上本地检查与线上验收均已完成；最终交付报告记录部署 run 与线上实测结果。
- 上一版界面（2026-12-29 初版交付）的测试基线：全量单测 1301 文件 / 10390 passed / 1 skipped / 0 failed、E2E 85 用例 = 33 passed / 52 skipped / 0 failed，证据在 `runtime/browser-verification-20261228-2320/`；仅作历史基线，不代表本轮最终结果。
- 最终对照截图矩阵 r6：`screenshots-final-verified4/` 共 100 张（1366×768、1920×1080、390×844、844×390 × 双端首页 top/scrolled、岗位、简历、投递、资料、设置 top/bottom、工作流、仅桌面说明、侧栏折叠/手机抽屉、资料箱、搜索、AI、面试等），`compare-report.json` 中 `errors.desktop=[]`、`errors.browser=[]`；滚动 `scrollTop` 与无横向溢出指标见 [功能矩阵](browser-feature-matrix.md) §7.2。r1/r2/r3/r5 为失败或中间快照、r4 为文案修复前的中间通过版，均保留不删但不作最终证据。
- 本轮证据目录（新建，未覆盖旧证据）：`runtime/browser-ui-remediation-20261229-f5d9687d/`——`checkpoint.md`、`shots/baseline/`（双端基线）、`shots/stage1/`、`shots/stage2/`、`shots/stage3-pages/`、`shots/pages-review/`、`shots/e2e-final-verified3/`、日志 `unit-final.log`、`e2e-all.log`、`stage1-scroll-e2e-final.log`、`stage2-shell-e2e-final.log`、`home-shared-e2e-rerun.log`、`targeted-unit.log` 等。最终对照截图 `screenshots-final-verified4/` 与 `compare-report.json`、线上实测 `pages-live/` 与 `pages-live-report.json` 以最终交付报告为准。
- 不把移动端仿真结果写成真机结果；iOS/Android 实机测试未执行。

## Stage A 数据内核验证摘要（2026-12-28，数据约定未变）

- 真实桌面 API/DB 流程生成虚构样本：2 个数据集、57+2 条业务行、3 个附件/图片、全局模型与网络配置、邮箱账户/凭据。
- 浏览器导入嵌套格式 7 → 实际新增/修改记录 → 刷新重开验证 IndexedDB 持久化 → 导出单包格式 7。
- 桌面 2.6.6 官方导入接口成功导入；根数据集表计数仅 `job` 从 3 变 4（唯一的浏览器新建记录），其余无差异；第二数据集零差异；3 个附件 SHA-256 在源包/浏览器/桌面落盘一致；合成 API Key、代理口令、邮箱凭据全部剥离。
- 证据目录：`runtime/browser-stage-a-20261228-2120/`（未跟踪，含 `stage-a-v2-comparison.json`、截图与 trace）。本轮 UI 返工不触碰数据内核；线上页面仍可导入桌面 format 7 collection/单包，完整往返以最终交付报告为准。
