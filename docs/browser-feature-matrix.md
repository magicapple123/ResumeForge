# 浏览器版功能矩阵与裁剪清单（ResumeForge Lite）

> **2026-12-30 最终口径（优先于下文全部历史描述）**：浏览器版现为「简历通轻量版 ResumeForge Lite」，严格只保留七个一级模块：首页 `/`、岗位广场 `/jobs`、简历中心 `/resumes`（含 `/resumes/edit`、`/resumes/preview` 制作台）、我的资料 `/profile`、模拟面试 `/interview`、AI 协作 `/ai`（浏览器特有）、设置 `/settings`。机器可读的桌面↔浏览器功能映射、桌面源码指纹、实现与测试证据登记在 `docs/browser-lite-parity.json`，由 `scripts/update_browser_lite_parity.py --check` 与 `backend/tests/test_browser_lite_sync.py`（含反证用例）及 Pages CI 校验：桌面源码变更但未审核更新浏览器适配、缺少浏览器实现/测试、桌面路由或浏览器路由未登记/多出已移除模块，都会直接失败。下文第 1–8 节保留为 2026-12-29 之前的历史矩阵记录，其中关于 21 个入口、知识库/统计/事实台账/回收站/资料箱/外部简历/多数据集/自动备份/恢复点/历史版本/面经/AI 生成简历等描述**均已被 Lite 最终范围取代**，不再代表当前实现。

**Lite 模块与桌面对应（摘要）**

| Lite 模块 | 桌面对应 | 保留能力 | 明确移除/差异 |
| --- | --- | --- | --- |
| 首页 | 桌面首页 | 欢迎、快捷操作、真实统计概览、最近简历、最近岗位、面试练习、数据安全提醒、桌面版推荐 | 无固定示例数据；空态为真实空态 |
| 岗位广场 | 桌面岗位广场 + JobMatchBatch* | 增删改查、收藏、分类标签、搜索/排序/筛选、详情、JD 管理、批量选择、粘贴文本/图片 OCR 识别填充（校对后保存）、岗位需求解读、匹配度分析、横向对比（复用结论/强制重分析/进度/取消/部分失败/参考分/历史批次） | 不支持 PDF/Word/TXT 招聘文件识别、多岗位批量识别、自动抓取；AI 对比使用 Lite 统一 8 任务与批次表 |
| 简历中心 | 桌面简历中心 + 三栏制作台 | 空白/模板新建、编辑、复制、重命名、删除（不可撤销）、搜索/筛选/排序、封面缩略图、预览；三栏制作台左栏仅「排版参数 / 本份简历结构 / 常用表达」，手动编辑/资料填充/照片/模板/字体字号颜色/行距/段落与区块间距/页边距/栏目管理排序显隐/自定义栏目/多经历/常用表达/撤销重做/自动与手动保存/实时预览/实际分页/缩放/专注预览/阅读模式/完整性检查/真实 PDF 下载/系统打印 | 不支持外部简历导入、按 JD 生成、AI 改写/定制、历史版本/命名版本/版本对比恢复、回收站；导出只有 PDF 与打印，精确预览与下载共用同一 PDF |
| 我的资料 | 桌面我的资料 | 13 分区基本信息/联系方式/证件照/教育/实习/工作/项目/校园/技能/证书/荣誉/自我评价/科研（论文/专利）/自定义字段、排序、隐藏、手动录入、粘贴、照片与填入简历 | 不支持 AI 整理/填充、PDF/Word 解析、图片简历 OCR |
| 模拟面试 | 桌面文字模拟面试 + 题库 | 三个页签；按岗位/简历/临时材料出题、基础/项目深挖/反问 HR、数量/难度/自定义/追加去重/手动编辑/参考答案/作答/AI 批改/练习历史；面试设置、多轮文字、智能追问、计时、暂停继续、提前结束、刷新中断恢复、历史会话、评分报告、改进建议；复盘手动/AI/历史 | 无语音识别/输入/朗读/录音/转写/摄像头/视频；无独立面经与自动回写简历；AI 轮次用统一 8 任务 |
| AI 协作 | 桌面相关 AI 能力（非独立页） | 8 类固定任务、手动 Prompt 与 API 直连、统一任务入口/状态/进度/历史/查看结果/失败重试/取消/关联记录/复制提示词/粘贴校验；密钥默认不保存，发送范围同意，隐藏/未授权资料与密钥不入提示词/日志/历史 | 不支持自定义提示词管理工作台、求职助手、任意工具调用、AI 生成/改写简历、AI 整理资料 |
| 设置 | 桌面设置（裁剪） | 浅/深/跟随系统、主题色、语言、AI 模型与 API Key 配置、连接测试、全量备份导出、覆盖恢复（先校验后确认）、迁移桌面、存储占用/持久化申请、备份提醒与最近备份、PWA 安装、检查更新、离线资源、版本/提交/构建时间/桌面版差异/关于/仓库反馈/下载桌面 | 单数据集；无多数据集/合并导入/回收站/恢复点/自动文件备份/桌面备份导入浏览器；版本与 commit 由构建注入 |
| 外壳与安全 | 桌面 AppShell / 数据备份 / PWA | 七模块导航、首用说明、隐藏项过滤、CAS 多标签防覆盖、备份剥离凭据、移除模块深链统一说明“已移至桌面完整版”且不显示仅桌面按钮 | 不把原型 HTML/iframe/截图/写死数据带入实现；SW 不缓存用户数据或密钥 |

**同步守卫**：`docs/browser-lite-parity.json` 登记 10 个功能域（含外壳、数据内核、移动端/PWA）的桌面源码 glob 指纹、浏览器源码、测试与 16 个桌面独占路由理由；`--write` 仅在人工审核后刷新指纹。反证测试修改指纹/浏览器 glob/测试 glob/路由登记均能精确变红。`frontend/tests/browser/lite.spec.ts` 为现行五项目 E2E；重构前 10 个旧 spec（155 用例）归档到 `frontend/tests/browser-legacy/` 仅作历史参考。

---

> **历史记录（2026-12-29 v3 原型还原改造，已被上方 Lite 口径取代）**：以 `frontend/src/browser/v3/` 为准。
> - 真实本地页面扩充：`/knowledge`（本地知识笔记，`knowledge_entry`）、`/research`（手动公司调研笔记，`company_research_run` 且 `status='manual'`，不伪造自动调研）、`/analytics`（按 `application_track` 当前状态实时统计，零分母显示空态）、`/claims` 与 `/claims/drill`（`claim_record` 人工核对，不改简历正文）、`/resumes/external`（粘贴/TXT/MD/JSON 副本导入为新简历）、`/favorites` 与 `/trash` 独立页面。
> - 仅桌面版改为 5 个入口：`/apply`、`/webform`、`/mail`、`/assistant`、`/skills`（说明页含用途/依赖/替代路径/桌面下载）。
> - 简历制作台升级为全屏三栏/双栏/单栏布局：v2 文档结构化编辑（栏目/条目/多标题字段/时间/正文/项目符号/行内加粗斜体下划线 runs）、实时 A4 分页（等字体与图片、标题与首行同页、长行按 180 字内标点断行不截断）、六模板、排版滑杆与单项重置、结构/常用表达（`resume_phrase` 可增删）/来源核对/历史/从资料填充/添加栏目/检查/版本（`resume_version` 每次保存追加）/导出（打印 PDF、HTML、Markdown、JSON 编辑副本）、草稿恢复、跨标签与同记录保存冲突处理。
> - AI 协作保留五类任务、手动/直连、发送前授权与历史；旧 `features/ai` 内核继续作为数据/协议层。
> - 已知边界：v3 已支持语言切换并完成外壳/设置/外观等公共区域的英文词条（`browserV3En.ts`，约 339 条），但业务页面仍有大量中文未翻译，英文模式目前是部分本地化，不能视为全站英文；AI 生成的 `draft=1` 简历可在制作台打开并保存转正，未保存前不出现在简历中心列表；`frontend/tests/browser/*.spec.ts` 已迁移到 v3 选择器与真实交互，Pages 工作流在上传产物前运行最小 Chromium 业务冒烟。
> 下文为上一轮（界面融合返工）的功能矩阵记录，数据兼容/备份/PWA 约定仍适用。

> 本文回答两件事：**桌面版每个页面在浏览器版变成了什么**，以及**哪些能力首发不做、用户去哪里替代**。范围以 2026-12-29 界面融合返工后的实现与 [browser-architecture.md](browser-architecture.md) 为准；界面文案与导航以最终落盘为准。本轮起点 commit `f5d9687d`，线上地址 <https://magicapple123.github.io/ResumeForge/> 不变；数据 schema、IndexedDB 版本、备份格式与内容、站点 origin 均未改动，只做 UI/布局、共享外壳与主题融合，无新增依赖。最终全量单测 `1303 个测试文件全部通过；10402 passed / 1 skipped / 0 failed（耗时 1257.07s；日志 unit-final-clean2.log，代码冻结后独占运行）`、最终全量 E2E `155 用例 = 47 passed / 108 skipped / 0 failed（日志 e2e-final-verified3.log；截图 shots/e2e-final-verified3/ 73 张）`、静态检查 `全部通过：format:check、lint（0 errors，128 warnings）、typecheck、桌面 build、build:browser、pnpm audit（无已知漏洞）、结构守卫 17 passed、docs registry/PII`、最终提交 `be0b7252`（实现）+ `391b178e`（测试）+ 本文档提交（main HEAD）、Pages 部署见最终交付报告（`pages-live/pages-live-report.json`）、线上版本 `browser/browser-version.json`（部署后 commit 为本次 main HEAD）、线上实测 `pages-live/pages-live-report.json` 与最终交付报告（部署后实测） 已完成最终验证（部署与线上实测见最终交付报告）；上一版基线（E2E 85 用例 = 33 passed / 52 skipped / 0 failed、单测 1301 文件 / 10390 passed）仅作历史对照。已知边界（真实模型 provider/CORS、iOS/Android 真机、自动文件备份真实权限过期）逐条标注。

相关文档：[浏览器版架构](browser-architecture.md) · [使用指南与数据风险](browser-edition.md) · [数据兼容与迁移](browser-data-migration.md) · [AI 协作](browser-ai.md) · [Pages 部署](browser-pages-deployment.md)

## 1. 口径与状态定义

浏览器预览版是**独立的静态构建**（`VITE_BROWSER_MODE=1`，产物 `frontend/dist-browser/`，base 固定 `/ResumeForge/`），不是把桌面后端搬到 Pages 上：

- 没有后端进程、没有账号、没有云同步、没有服务端数据库；业务数据是当前浏览器 IndexedDB 里的真实 SQLite 字节（与桌面 2.6.6 同构的 schema，revision `0042_job_queue_only`、epoch 2、备份格式 7）。
- 页面通过 `useBrowserPlatform()` 与 `features/*/repository.ts` 访问数据，不调用 `/api/*`；AI 直连是浏览器直接向用户填写的模型服务地址发请求。
- 桌面版保持完整能力；浏览器版裁剪的页面**只影响入口与界面**，不会删除导入数据里的对应表或记录，导出后桌面版仍能读到。

| 状态 | 含义 |
| --- | --- |
| **保留并适配** | 核心工作流保留，改用浏览器本地数据/SQLite/文件能力实现；只删去依赖后端或桌面自动化的子能力 |
| **简化改造** | 不再保留独立完整页面，改为筛选视图、重定向或只保留附件管理 |
| **裁剪** | 浏览器内不做；原路由仍保留，渲染浏览器版说明页（`UnavailablePage`），不白屏、不静默跳回首页；其中 9 个入口仍在侧栏保留并标“仅桌面版”，2 个为裁剪子路由（`/claims/drill`、`/resumes/external`，无侧栏入口） |
| **新增** | 桌面版没有独立页面，浏览器版新增的页面（`/ai`、`/search`），追加在 19 个桌面入口之后 |

**通用裁剪原因**（后文逐条只写差异）：

1. 依赖桌面本地后端：FastAPI 服务、SQLite 桌面文件系统、导出/OCR/PDF 渲染管线、任务队列与 SSE。
2. 依赖桌面自动化或外部账号：CDP 专用浏览器、招聘站点适配器、IMAP/OAuth 邮箱同步、系统安全存储（DPAPI / Keychain / Secret Service）。
3. 依赖 Agent 编排：多轮助手、工具调用、写入提案、MCP、技能、联网研究、长任务/批量任务。
4. 首发优先保证“本地数据 + 备份往返 + 五类 AI + 核心求职资料”的闭环；其余能力在桌面版保留，数据随备份往返不丢。

**数据原则**：裁剪页面对应的桌面表（如邮箱账户、知识库、事实台账、助手会话、投递队列、模拟面试会话等）在浏览器导入后**原样留在 SQLite 中**，浏览器不改写、不删除；导出时整库带走。唯一会按安全规则改动的是凭据（见 [数据迁移 `4`](browser-data-migration.md)）。本轮 UI 返工不改上述数据规则，线上页面仍可导入桌面 format 7 collection/单包。

## 2. 路由与侧栏总表

桌面路由表：`frontend/src/appRoutes.tsx`；桌面侧栏：`frontend/src/features/shell/navigationConfig.ts`（主区 + 资料区，部分模块可在设置里隐藏）。浏览器导航以桌面 `NAVIGATION_ITEMS` 为单一来源（`frontend/src/browser/ui/browserNavigation.ts`）：

- **19 个桌面入口保持桌面顺序**（首页、岗位广场、简历中心、投递台、网申填表、邮件、求职进度、模拟面试、求职助手、设置、我的资料、收藏夹、资料箱、知识库、工作台、公司调研、求职统计、事实台账、回收站），再追加浏览器额外能力 **AI 协作**（`/ai`）、**搜索**（`/search`），共 21 项。
- **9 个桌面入口标“仅桌面版”**（侧栏菜单项带标签，点击进入说明页）：`/apply`、`/webform`、`/mail`、`/assistant`、`/knowledge`、`/skills`、`/research`、`/analytics`、`/claims`。`/favorites`、`/trash` 是浏览器等价能力（筛选视图重定向），**不标**仅桌面。
- 浏览器核心页面：`/`、`/profile`、`/jobs`、`/resumes`、`/tracker`、`/interview`、`/ai`、`/materials`、`/search`、`/settings`。
- 简化重定向：`/favorites` → `/jobs?favorite=1`；`/trash` → `/jobs?view=trash`。
- 裁剪说明页（11）：`/apply`、`/webform`、`/mail`、`/analytics`、`/research`、`/assistant`、`/knowledge`、`/skills`、`/claims`、`/claims/drill`、`/resumes/external`。
- 其他路径（`*`）：重定向到 `/`。

**共享外壳与页头（本轮已对齐桌面）：**

- 品牌区（`ThemeLogo`）、侧栏、菜单、页头、移动抽屉复用桌面 `AppShellScaffold`；侧栏品牌区与“使用指南”固定，中间导航列表自身滚动（全量 21 项，当前项自动滚入视野）；移动抽屉复用桌面 `MobileNavigation`，可滚动到底、选中项自动滚入视野。
- 页头动作：主题切换（默认浅色，支持浅色/深色/跟随系统，持久化 `localStorage`，不请求 `/api/settings/global`）、当前数据集下拉、保存状态、预览版版本徽标（点击打开「版本与更新」）、语言切换（zh-CN / en-US）、安装（可用时）、桌面版下载、GitHub 入口；移动端滚动超过 240px 在页头标题行右上显示“回到顶部”，不挤压动作区、不改变页头高度。页头**不提供**全站搜索；搜索入口为导航项 `/search` 与首页搜索卡。
- 首次使用说明移到共享外壳：任何深链首次进入都会弹出（含桌面版下载按钮、移动端可滚动内容）；侧栏/抽屉的“使用指南”可重开。保存状态、离线/更新/保存失败横幅显示在唯一主滚动区顶部。
- 桌面隐藏模块逻辑保留；浏览器不读取桌面导航可见性设置，全量展示 21 项；额外项独立追加，不改桌面 primary/space 顺序。
- **滚动**：唯一主滚动容器为 `.app-content`（`data-testid=scroll-container`）；桌面/移动端同一结构；路由切换与 Back/Forward 重置滚动；设置/资料长页末尾 CTA 可达。

桌面侧栏 19 项与浏览器的对应关系（浏览器页面标题与桌面一致）：

| 桌面侧栏项 | 桌面路由 | 桌面是否必显 | 浏览器去向 |
| --- | --- | --- | --- |
| 首页 | `/` | 是 | 首页（保留并适配；复用桌面首页展示组件） |
| 岗位广场 | `/jobs` | 是 | 岗位广场（保留并适配；桌面式工具栏 + Ant Design Table） |
| 简历中心 | `/resumes` | 是 | 简历中心（保留并适配；桌面式工具栏 + Ant Design Table） |
| 投递台 | `/apply` | 是 | 裁剪（说明页；侧栏标“仅桌面版”） |
| 网申填表 | `/webform` | 否 | 裁剪（说明页；侧栏标“仅桌面版”） |
| 邮件 | `/mail` | 是 | 裁剪（说明页；侧栏标“仅桌面版”） |
| 求职进度 | `/tracker` | 否 | 求职进度（保留并适配；桌面式页头 + 指标带 + Tabs） |
| 模拟面试 | `/interview` | 否 | 模拟面试（保留并适配，剪掉模拟对话/语音；统一页头与卡片） |
| 求职助手 | `/assistant` | 否 | 裁剪（说明页；侧栏标“仅桌面版”）；五类固定 AI 工作流去 `/ai` |
| 设置 | `/settings` | 是 | 设置（保留并适配；桌面设置风格左目录 + 长页卡片） |
| 我的资料 | `/profile` | 是 | 我的资料（保留并适配；桌面资料页风格左目录 + 卡片） |
| 收藏夹 | `/favorites` | 否 | 简化：重定向 `/jobs?favorite=1`（不标仅桌面） |
| 资料箱 | `/materials` | 否 | 资料箱（保留并适配；只管理附件字节，统一页头与卡片） |
| 知识库 | `/knowledge` | 否 | 裁剪（说明页；侧栏标“仅桌面版”） |
| 工作台（技能/版式/MCP） | `/skills` | 否 | 裁剪（说明页；侧栏标“仅桌面版”）；模板在 `/resumes` 内置 6 套 |
| 公司调研 | `/research` | 否 | 裁剪（说明页；侧栏标“仅桌面版”） |
| 求职统计 | `/analytics` | 否 | 裁剪（说明页；侧栏标“仅桌面版”） |
| 事实台账 | `/claims` | 否 | 裁剪（说明页；侧栏标“仅桌面版”） |
| 回收站 | `/trash` | 否 | 简化：重定向 `/jobs?view=trash`（不标仅桌面）；简历在简历页“已删除”视图恢复 |

不在侧栏的桌面子页：`/resumes/external`（外部简历）、`/claims/drill`（事实核对）→ 裁剪说明页。浏览器不读取桌面“隐藏模块”设置，21 项全量展示；裁剪路由仍可直接访问并看到说明页。

裁剪路由统一渲染 `ui/UnavailablePage.tsx`：

- 页头使用对应桌面标题（投递台 / 网申填表 / 邮件 / 求职助手 / 知识库 / 工作台 / 公司调研 / 求职统计 / 事实台账 / 事实核对 / 外部简历）与“仅桌面版”标签。
- 正文固定结构：① 桌面版中的用途；② 浏览器版不支持的具体依赖（FastAPI、本地文件、浏览器自动化、邮件同步、助手编排、向量检索等）；③ 浏览器中可用的替代路径与逐路由替代入口按钮；④ 明确“数据会原样保留，不删不改”；⑤ 需要完整功能时的桌面正式版下载按钮（版本 metadata 的 `desktopReleaseUrl`，缺失时回落 releases 页面）；⑥ 返回首页。
- 说明页不白屏、不静默回首页；11 个裁剪路由均由 `navigation-shell.spec.ts` 逐条断言。

## 3. 功能矩阵

> “验证测试”列：`实测` 表示已有可核对的运行证据（文件名 + 用例名/覆盖范围）；`未单独覆盖` 表示共用实现或仅由相关流程覆盖、没有独立用例。单测落在 `frontend/src/browser/**/*.test.ts(x)`（Vitest），E2E 落在 `frontend/tests/browser/*.spec.ts`（Playwright，配置 `frontend/playwright.browser.config.ts`）。本轮已实测：导航单测 4 项；首页单测 3 项；lead-owned 定向单测 27 files / 206 tests；pages-ops 99 tests；pages-library 72 tests；`cjkRatchet` 19 passed / 1 skipped；滚动 / 导航外壳 / 首页共享 E2E 分别 6 / 4 / 4 passed（各 6 / 4 / 4 skipped）。最终全量单测以 `1303 个测试文件全部通过；10402 passed / 1 skipped / 0 failed（耗时 1257.07s；日志 unit-final-clean2.log，代码冻结后独占运行）` 为准，最终全量 E2E 以 `155 用例 = 47 passed / 108 skipped / 0 failed（日志 e2e-final-verified3.log；截图 shots/e2e-final-verified3/ 73 张）` 为准；上一版（2026-12-29 初版交付）基线为 1301 测试文件 / 10390 passed / 1 skipped / 0 failed、E2E 85 用例 = 33 passed / 52 skipped / 0 failed，仅作历史对照。

| 桌面页面 / 入口 | 依赖的后端服务 / API | 浏览器处理方式 | 状态 | 验证测试 | 裁剪原因与替代方式 |
| --- | --- | --- | --- | --- | --- |
| **首页** `/`（主区第一项） | `/api/stats`、`/api/analytics`、`/api/reminders`、`/api/notifications`、岗位/简历列表；analytics、reminder、assistant task 服务 | 复用桌面首页展示组件，数据来自当前数据集的本地适配层（`features/home/homeData.ts`），不请求 `/api`：`FirstDeliveryPanel`（本地三阶段，第三步适配为“导出并记录投递”，因浏览器无事实台账）、`StatsCards`（岗位总数 / 开放中岗位 / 已生成简历 3 卡）、`RemindersCard`（列表 + 月历，月历使用共享 `CalendarMonth` 只读组件与本地提醒数据）、`HomeTodoCard`（补全资料 / 逾期提醒）、`ShortcutsCard`（默认 7 个可用入口：岗位广场、简历中心、求职进度、模拟面试、AI 协作、搜索、设置；编辑仍可选全部导航）、`SearchCard`（本地搜索适配，不请求 `/api`）、`LatestCards`（本地最近岗位/简历/投递，深链 `/jobs?job_id=`、`/resumes?resume_id=`、`/tracker?track=`）。底部“浏览器本地数据”辅助 Card 承载备份状态 / 立即导出 / 管理备份 / 查看首次说明 / 存储占用 / 版本信息，不取代桌面主区域。首次使用说明位于共享外壳（全局可弹、含桌面下载按钮、移动端可滚动）。不放服务端待办、通知中心、后台任务卡与助手面板 | 保留并适配 | 本轮：`HomePage.test.tsx` 3 项（加载骨架/空态、数据态、保存事件刷新）；`home-shared.spec.ts` 4 passed / 4 skipped（空工作区、导入数据驱动统计/提醒/月历/本地搜索/深链/备份导出、保存态刷新、390 窄屏无横向溢出）；lead-owned 定向单测 27 files / 206 tests 含 `src/pages/HomePage.test.tsx` 14 项与首页子组件。上一版 E2E：`smoke.spec.ts` 启动/首次说明/深链、`pwa.spec.ts` 离线/重启/安装/版本抽屉 | 服务端统计/通知/后台任务/助手依赖后端编排，不搬；替代：本地统计卡 + 待办 + 提醒/月历 + 最近记录 + 备份/存储/版本辅助卡 + 各核心页 |
| **我的资料** `/profile`（资料区首项） | `/api/profile/workspace`、`/api/profile/sections`、`/api/profile/groups`、`/api/profile/current-group`、`/api/profile/current/projection`、`/api/profile`、`/api/materials`；`profile/*` 服务 | 页面标题「我的资料」，采用桌面设置/资料页风格：左侧分区目录 + antd Card + `--rf-*` token（移动端目录为 `Select`）；读写 `profile_entry` 的 13 个内置板块条目（`basic_info`、`summary` 单条，其余板块多条目）；按分区保存（只写有修改的条目）、新增/删除条目、删除确认、未保存修改计数、保存失败重试、`#profile-section-<key>` 深链；支持照片上传/更换/移除（PNG/JPEG/WebP、≤2 MB，存为 data URL；桌面引用的照片只提示无法预览，不自动改写）；AI 生成读取脱敏投影。**不显示/编辑桌面自定义分区与额外字段、方案管理、网申资料视图、照片裁剪与旧库升级**（导入的自定义数据原样保留；界面会提示回桌面使用） | 保留并适配 | 上一版单测 34 项：`features/profile/{ProfilePage,ProfilePhotoField}.test.tsx`、`profileModel.test.ts`、`repository.test.ts`；E2E：`profile-jobs.spec.ts`「profile entries, photo and deep links persist across a reload」、`cross-browser.spec.ts` 复测。本轮：lead-owned 定向单测 27 files / 206 tests 覆盖资料相关组件；页面标题/目录布局与 390px 无横向溢出经 `shots/pages-review/` 复核；长资料页末尾 CTA 由 `scrolling.spec.ts` 验证可达 | 桌面“当前方案/管理方案、自建板块与字段、网申资料、照片裁剪、旧库升级提示”是桌面专属交互；替代：资料条目与自定义数据迁移到桌面版后继续使用；数据不丢 |
| **岗位广场** `/jobs`（主区） | `/api/jobs`（CRUD/搜索/筛选/收藏/软删与恢复）、`/api/jobs/import/from-url`、`/api/jobs/{id}/analysis`、`/api/jobs/{id}/match-analysis`、`/api/candidate-jobs`、`/api/collect`、`/api/favorites`；`job/*`、`jd/*`、`text_extraction` 等 | 页面标题「岗位广场」；桌面式工具栏 + Ant Design Table（保留原 `data-testid` 与能力；390px 无整页横向溢出，宽表在自身容器内横向滚动）；支持 `?job_id=<id>` 深链直接打开详情（首页最近岗位同用）。列表/详情/新建/编辑；「导入岗位」含「JSON 批量导入」（单对象或数组；字段 `title`、`company`、`location`、`salary`、`job_type`、`status`、`description`、`requirements`、`additional_info`、`source_url`、`origin_source`、`note`、`favorite`；逐条校验并报告跳过原因）与「粘贴 JD 文本」（JD 原文入岗位描述，录入方式记为“粘贴文本识别”）；搜索（`?q=` 覆盖标题/公司/地点/描述/要求/备注，LIKE 转义）与状态/类型/「只看收藏」（`?status=`/`?job_type=`/`?favorite=1`）筛选；列表按更新时间倒序、最多显示最近 500 条并提示截断；收藏/取消收藏；「回收站」视图（`?view=trash`）恢复/「返回在用岗位」；删除为软删；`/favorites` 重定向 `?favorite=1`；详情为只读，保留岗位备注图数量、仅投递队列岗位（`queue_only` 显示「仅投递队列」标记、不隐藏）等桌面数据并提示保留；「AI 解读」「AI 匹配」分别跳转 `/ai?workflow=jd_analysis&jobId=<id>` 与 `/ai?workflow=job_match&jobId=<id>` | 保留并适配 | 上一版单测 41 项：`features/jobs/{JobsPage,repository,importJobs,jobFields}`；E2E：`profile-jobs.spec.ts`、`cross-browser.spec.ts`。上一版单测（`JobsPage.test.tsx`/`repository`/`importJobs`/`jobFields`）作为基线；本轮 `home-shared.spec.ts` 验证 `?job_id=` 深链，`pages-review`/最终对照截图复核桌面式表格、列宽与 390px 内宽表滚动；本轮最终单测/构建以 `1303 个测试文件全部通过；10402 passed / 1 skipped / 0 failed（耗时 1257.07s；日志 unit-final-clean2.log，代码冻结后独占运行）` 为准 | 裁剪：CSV 导入导出、链接/官网采集、截图/文档 OCR、多岗位自动拆分、批量采集、AI 对比选岗、ATS 检查、投递队列、备选岗位、备注图片编辑（导入的 `note_images`/关键词/分析缓存只读保留）。原因：依赖后端解析/采集与浏览器自动化。替代：手工/粘贴文本/JSON 导入；复杂解析与采集回桌面版；AI 解读与匹配去 `/ai` |
| **简历中心** `/resumes`（主区） | `/api/resumes`、`/api/resume-templates`、`/api/resumes/{id}/export`、`/api/resumes/.../layout`、`/api/ats`、`/api/ai-tasks`；`resume/*`、PDF/DOCX 导出管线 | 页面标题「简历中心」；桌面式工具栏 + Ant Design Table（保留原 `data-testid` 与“预览/导出/编辑/删除/恢复”等能力；390px 无整页横向溢出，宽表在自身容器内横向滚动）；支持 `?resume_id=<id>` 深链打开预览（首页最近简历同用）。列表/搜索；「新建简历」（正文按“我的资料”当前内容生成，保存后可编辑）；「AI 生成」跳 `/ai?workflow=resume_generate`（可带 `jobId`），「AI 润色」跳 `/ai?workflow=resume_polish&resumeId=<id>`；编辑器改标题/关联岗位/模板/语言（只影响导出语言与小节标题，不翻译正文）/备注与正文条目（v2 结构：小节、条目、要点/段落、隐藏、删减；旧版结构正文只读、可导出原 JSON）；6 套内置模板 经典/现代/精简/优雅/极简/学术（`classic`/`modern`/`compact`/`elegant`/`minimal`/`scholar`，旧模板按经典呈现并提示改用内置模板）；「预览与导出」：预览、打印 / 另存为 PDF（浏览器打印对话框）、导出 HTML / Markdown / JSON；删除为移入回收站（页内「已删除」视图可恢复） | 保留并适配 | 上一版单测 24 项：`features/resumes/__tests__/{ResumesPage,repository,exportResume}`；E2E：`resumes-tracker-interview.spec.ts`、`cross-browser.spec.ts`。上一版单测（`ResumesPage.test.tsx`/`repository`/`exportResume`）作为基线；本轮 `home-shared.spec.ts` 验证 `?resume_id=` 深链，`pages-review`/最终对照截图复核桌面式表格与 390px 内宽表滚动；本轮最终单测/构建以 `1303 个测试文件全部通过；10402 passed / 1 skipped / 0 failed（耗时 1257.07s；日志 unit-final-clean2.log，代码冻结后独占运行）` 为准 | 裁剪：桌面精确 PDF 引擎（分页、字体嵌入、水印、批量导出）、排版滑杆/文档模式/版式诊断/智能排版、自动翻译与双语变体、版本对比/命名版本、外部简历、交付存档重放、批量导出/投递。原因：需要后端排版与导出管线。替代：6 套内置模板 + 浏览器打印/另存为 PDF + HTML/MD/JSON 下载；精细排版与精确 PDF 回桌面版 |
| **外部简历** `/resumes/external`（简历中心子页，不在侧栏） | `/api/external-resumes`、`/api/external-resumes/.../recognize`、`.../edits`、`.../quality`、`.../suggestions`；`external_resume_*` 服务 | 说明页（UnavailablePage）：标题「外部简历」+“仅桌面版”标签；列出用途 / 具体依赖 / 替代入口（资料箱、简历中心）/ 数据保留 / 桌面下载 / 返回首页 | 裁剪 | 本轮 `navigation-shell.spec.ts` 逐条覆盖 11 个裁剪路由；上一版 `smoke.spec.ts`「renders every retained route and the trimmed-route explanation page」直接访问 `/resumes/external` 并断言说明页；无独立组件单测 | 依赖后端 PDF 解析/OCR、可重排副本与历史版本、投递与匹配联动；替代：桌面版；数据随备份保留 |
| **投递台** `/apply`（主区） | `/api/apply`、`/api/collect`、`/api/candidate-jobs`、`/api/login-status`；`services/apply/*`、`sites/*`、`browser/*`（CDP） | 说明页（UnavailablePage）：标题「投递台」+“仅桌面版”标签；替代入口为求职进度、岗位广场、简历中心；不静默回首页 | 裁剪 | 本轮 `navigation-shell.spec.ts` 逐条覆盖 11 个裁剪路由（页头标题、仅桌面版标签、用途/限制/替代/数据保留/下载/返回首页）；上一版 `smoke.spec.ts` 同用例断言 `/apply` 渲染说明页；无独立组件单测 | 依赖后端投递队列、招聘站点适配器与专用浏览器自动化；替代：`/tracker` 手工记录投递进度与提醒；岗位匹配用 `/ai` 的 `job_match`；完整投递回桌面版 |
| **网申填表** `/webform`（主区，可隐藏） | `/api/webform`、`/api/ocr`；`services/webform/*`、CDP 专用浏览器 | 说明页（UnavailablePage） | 裁剪 | 说明页（UnavailablePage）：页头桌面标题 + “仅桌面版”标签 + 六段结构；`navigation-shell.spec.ts` 逐条覆盖 11 个裁剪路由；上一版 `smoke.spec.ts` 覆盖 `/apply`、`/claims/drill`、`/resumes/external`；无独立组件单测 | 依赖后端表单引擎、字段映射与专用浏览器读写页面；替代：桌面版；可把网申资料保留在“我的资料”文本中手工复制 |
| **邮件** `/mail`（主区） | `/api/mail`；IMAP/OAuth、系统安全存储（DPAPI/Keychain/Secret Service）、附件缓存与 AI 草稿 | 说明页（UnavailablePage） | 裁剪 | 说明页（UnavailablePage）：页头桌面标题 + “仅桌面版”标签 + 六段结构；`navigation-shell.spec.ts` 逐条覆盖 11 个裁剪路由；上一版 `smoke.spec.ts` 覆盖 `/apply`、`/claims/drill`、`/resumes/external`；无独立组件单测 | 依赖后端邮箱同步、授权凭据与云端邮件服务；浏览器无账号/云同步且备份会剥离邮件凭据。替代：桌面版；导入的邮箱账户保留但恢复后状态为 `reauth_required` |
| **求职进度** `/tracker`（主区，可隐藏） | `/api/tracker`、`/api/reminders`、`/api/followups`、`/api/notifications`；`tracker.py`、`reminder_service.py` | 页面标题「求职进度」；桌面式 `PageHeader` + 统计指标带 + Tabs + 工具栏 + antd Card；页签「投递进度」「提醒」。投递进度：添加/编辑/删除、搜索、状态筛选、阶段说明、投递日期、状态日期、下一步/日期、渠道、链接、备注、关联岗位/简历（保存简历标题快照）、状态历史抽屉、快捷改状态（记为今天并写入历史）；状态为已投递/筛选中/测评/笔试/面试/已录用/已结束/待确认。提醒：新增/编辑/删除、标记完成/恢复待办、按状态筛选；类型含面试/测评笔试截止/催 HR 回复/其他，可关联投递/岗位/简历。**提醒只在本页与首页汇总显示，不发送浏览器通知或系统提醒**；删除投递记录会同时删除其状态历史，关联提醒保留但解除关联。不做自动投递、邮件回读、投递队列与自动跟进巡检 | 保留并适配 | 上一版单测 41 项（22:15 快照）：`features/tracker/{TrackerPage,repository,trackerUtils}`（投递 CRUD/重复校验/状态历史/快捷改状态/关联快照、提醒增改删/完成/恢复/到期状态、删除确认）。E2E：`resumes-tracker-interview.spec.ts`「tracker records, status history, reminders and completion」、`cross-browser.spec.ts` 复测；本轮 pages-ops 定向 99 tests 通过（tracker/interview 等），页面复核截图覆盖桌面式页头/指标带/Tabs 与 390 布局 | 裁剪：自动投递、队列、邮件生成/回读进度、跟进巡检通知、路线图分析等后端编排；替代：本地手工记录与提醒（仅页内可见）；桌面版保留自动化；AI 准备下一步可去 `/ai` |
| **模拟面试** `/interview`（主区，可隐藏） | `/api/interview`（会话、作答、流式、结束报告）、`/api/interview-experiences`、`/api/interview/questions/review`；题库/复盘/面经服务 | 页面标题「模拟面试」，统一 `PageHeader`/Card/Tag/按钮与间距；三个页签：**面试准备**（题库历史 `question_bank_record`，固定三类题组 基础题/项目深挖题/反问HR题；「新建准备集」手工维护，或保存来自 `/ai` 的 `interview_prep` 结果；查看/编辑/删除）、**面试记录**（`interview_experience`：标题、公司、岗位、关联岗位、日期、轮次、难度、标签、被问到的问题、正文）、**面试复盘**（`interview_review_record`：被问问题、重点问题、答题框架、关键要点、可能追问、容易踩坑；已有优化建议只读原样保留）；「AI 面试准备」按钮跳转 `/ai?workflow=interview_prep&jobId=<id>`（未选岗位时只带 workflow）。全部本地；删除为永久删除并说明范围 | 保留并适配 | 上一版单测 49 项（22:15 快照）：`features/interview/__tests__/{InterviewPage,repository,helpers}`（三类题组、准备集/记录/复盘 CRUD、关联与日期、删除确认）。E2E：`resumes-tracker-interview.spec.ts`「interview prep, experience record and review CRUD」、`cross-browser.spec.ts` 复测；本轮 pages-ops 定向 99 tests 通过，页面复核截图覆盖统一页头/卡片与 390 布局 | 裁剪：模拟面试对话、流式作答、实时追问、语音/摄像头、评分报告生成、面经联网/助手联动。原因：需后端编排/流式/媒体权限。替代：AI 准备题库 + 手工记录 + 人工复盘；完整模拟回桌面版；桌面模拟会话记录保留在库中 |
| **求职助手** `/assistant`（主区，可隐藏；含投投悬浮球） | `/api/assistant*`（会话、消息、流式、工具、写入提案、权限与记忆、技能、联网搜索、任务卡）；助手工具注册表 | 说明页（UnavailablePage）：标题「求职助手」+“仅桌面版”标签；替代入口为 AI 协作、搜索、岗位广场；不提供投投悬浮球与多轮助手 | 裁剪 | 说明页（UnavailablePage）：页头桌面标题 + “仅桌面版”标签 + 六段结构；`navigation-shell.spec.ts` 逐条覆盖 11 个裁剪路由；上一版 `smoke.spec.ts` 覆盖 `/apply`、`/claims/drill`、`/resumes/external`；无独立组件单测 | 依赖多轮 Agent 编排、工具调用、写入确认、MCP/技能与联网；替代：`/ai` 五类固定工作流（API 直连/手动协作）；完整助手回桌面版 |
| **设置** `/settings`（主区末位） | `/api/settings*`、`/api/settings/datasets*`、`/api/backups*`、`/api/system`、`/api/update`；`settings_service.py`、`data_backup/*`、`update_check.py` | 页面标题「设置」；桌面设置风格：左侧目录（数据与迁移 / 浏览器版）+ 全部分区同一长页 + antd Card，移动端目录为 `Select`；顶部有「前往 AI 协作与密钥管理」入口；详见 §4。AI 配置与密钥管理只在 `/ai` | 保留并适配 | 上一版单测/内核：core 11 文件 103 项（22:20）与 PWA/版本 52 项；页面无独立 settings 单测。E2E（实测）：`smoke.spec.ts` 渲染 `/settings`；`materials-search-data.spec.ts`「datasets, backup export, new/replace import, recovery point and rejection without data loss」；`pwa.spec.ts` 离线/重启与版本抽屉；独立脚本 `runtime/browser-update-safety.mjs` 验证更新保护；本轮滚动 E2E 验证设置长页末尾 CTA 可达，页面复核截图覆盖桌面/390 与移动目录 `Select`；无独立设置组件单测 | 桌面设置中的 AI 模型/搜索/代理/出网/语音/通知/更新安装等不搬；替代：AI 配置在 `/ai`；主题与语言切换在页头；运行时更新由浏览器版 PWA 更新提示承担；桌面更新仍用桌面版 |
| **收藏夹** `/favorites`（资料区，可隐藏） | `/api/favorites`、`/api/jobs`、`/api/resumes`、`/api/external-resumes`；`favorites_resumes.py` | 重定向到 `/jobs?favorite=1`：岗位列表的收藏筛选视图；不提供简历/外部简历收藏页签 | 简化改造 | 上一版已覆盖：岗位页收藏筛选（`JobsPage.test.tsx`）；E2E：`smoke.spec.ts` 断言 `/favorites` 重定向 `/jobs?favorite=1` | 桌面收藏夹混合岗位、内部简历、外部简历；浏览器只保留岗位收藏筛选（与岗位页收藏字段共用）。替代：桌面版查看简历/外部简历收藏；数据保留 |
| **资料箱** `/materials`（资料区，可隐藏） | `/api/materials`、`/api/user-files`、`/api/attachments`、OCR/文本提取；`materials.py`、`user_files` | 页面标题「资料箱」，统一 `PageHeader`/Card/Tag/按钮与间距；只管理当前数据集的 `user_file` 记录与浏览器内原件（含桌面导入的附件、岗位备注图、个人照片副本、助手附件等各类来源）：上传（单个 ≤25 MB、不能为空、内容相同去重）、按文件名筛选、下载、删除；删除带范围说明并同时删除 `user_file` 行与原件；若还有其它记录指向同一原件，本次只删记录、保留原件；删除被桌面简历/记录引用的附件时提示桌面回导可能缺引用；支持清理无对应记录的「待清理的附件原件」。不重建桌面资料卡片、链接/笔记卡片、OCR 文本提取与知识卡片 | 简化改造 | 上一版单测：`features/materials/{repository,naming,format}.test.ts` 与 `MaterialsPage.test.tsx`（上传/下载/删除/共享原件/孤立原件等）。E2E：`materials-search-data.spec.ts`「materials upload, download, search and deletion」、`cross-browser.spec.ts` 在 4 个非 Chromium 项目复测；本轮 pages-library 定向 72 tests 通过 | 桌面资料箱是卡片+附件+OCR+助手引用的复合对象；浏览器只做 `user_file` 附件字节管理，避免半套卡片模型；替代：资料卡片、OCR、知识沉淀回桌面版；附件随全量备份往返（`user_files`） |
| **知识库** `/knowledge`（资料区，可隐藏） | `/api/knowledge`；`knowledge_service.py`、FTS 表 | 说明页（UnavailablePage） | 裁剪 | 说明页（UnavailablePage）：页头桌面标题 + “仅桌面版”标签 + 六段结构；`navigation-shell.spec.ts` 逐条覆盖 11 个裁剪路由；上一版 `smoke.spec.ts` 覆盖 `/apply`、`/claims/drill`、`/resumes/external`；无独立组件单测 | 依赖桌面知识条目编辑/Markdown 渲染/助手引用/研究归档；替代：桌面版；数据（`knowledge_entry`、FTS 影子表）随备份保留 |
| **工作台** `/skills`（资料区，可隐藏；技能/版式/MCP） | `/api/assistant/skills`、`/api/mcp`、版式/主题设置接口；`assistant_skills.py`、`mcp/*` | 说明页（UnavailablePage）；浏览器不提供自制技能、MCP、版式参数滑杆与自定义模板 | 裁剪 | 说明页（UnavailablePage）：页头桌面标题 + “仅桌面版”标签 + 六段结构；`navigation-shell.spec.ts` 逐条覆盖 11 个裁剪路由；上一版 `smoke.spec.ts` 覆盖 `/apply`、`/claims/drill`、`/resumes/external`；无独立组件单测 | 依赖后端技能安装/MCP 连接与桌面版式系统；替代：简历页内置 6 套模板与有限字段编辑；完整版式和技能/MCP 回桌面版 |
| **公司调研** `/research`（资料区，可隐藏） | `/api/research`；`company_research.py`、联网抓取/搜索、LLM 简报 | 说明页（UnavailablePage） | 裁剪 | 说明页（UnavailablePage）：页头桌面标题 + “仅桌面版”标签 + 六段结构；`navigation-shell.spec.ts` 逐条覆盖 11 个裁剪路由；上一版 `smoke.spec.ts` 覆盖 `/apply`、`/claims/drill`、`/resumes/external`；无独立组件单测 | 依赖后端联网抓取、搜索与引用简报，浏览器直连模型无法安全抓取公司资料；替代：`/ai` 的 `jd_analysis` 只基于用户提供的岗位文本做解读（不等于公司调研）；桌面版完整调研；数据保留 |
| **求职统计** `/analytics`（资料区，可隐藏） | `/api/analytics`、`/api/stats`；analytics 服务 | 说明页（UnavailablePage） | 裁剪 | 说明页（UnavailablePage）：页头桌面标题 + “仅桌面版”标签 + 六段结构；`navigation-shell.spec.ts` 逐条覆盖 11 个裁剪路由；上一版 `smoke.spec.ts` 覆盖 `/apply`、`/claims/drill`、`/resumes/external`；无独立组件单测 | 依赖后端聚合报表与简历健康度；替代：`/tracker` 查看手工进度记录；完整看板回桌面版；数据保留 |
| **事实台账** `/claims`（资料区，可隐藏） | `/api/claims`；`claims.py`、`claim_draft.py` | 说明页（UnavailablePage）；浏览器 AI 不读取 `claim` 表 | 裁剪 | 说明页（UnavailablePage）：页头桌面标题 + “仅桌面版”标签 + 六段结构；`navigation-shell.spec.ts` 逐条覆盖 11 个裁剪路由；上一版 `smoke.spec.ts` 覆盖 `/apply`、`/claims/drill`、`/resumes/external`；无独立组件单测 | 依赖后端台账草拟、确认状态与生成准入；浏览器首发无台账工作流，AI 仅基于岗位/简历/资料/选段；替代：桌面版；数据保留 |
| **回收站** `/trash`（资料区末项，可隐藏） | `/api/trash`；24 类软删注册表 | 重定向 `/jobs?view=trash`：只展示岗位软删列表并支持恢复；简历的软删在 `/resumes` 的“已删除”视图恢复；投递记录、提醒、面试记录/复盘、题库、附件等为带范围说明的确认后直接删除，不进全局回收站 | 简化改造 | 上一版已覆盖：`JobsPage.test.tsx`（软删/恢复/`?view=trash`）、`ResumesPage.test.tsx`（移入回收站/恢复/`?view=trash`）；E2E：`smoke.spec.ts` 断言 `/trash` 重定向 `/jobs?view=trash`，`profile-jobs.spec.ts` 覆盖岗位软删与回收站恢复 | 桌面 24 类统一回收站需要每类页面与恢复动作；浏览器首发把可恢复范围收敛为岗位与简历，其余显式确认删除；桌面其它软删记录保留在库中但浏览器不展示，可回桌面恢复。替代：岗位页/简历页内恢复 |
| **事实核对** `/claims/drill`（子页，不在侧栏） | `/api/drill`；`drill/*`、LLM 追问/评分 | 说明页（UnavailablePage）：标题「事实核对」+“仅桌面版”标签；替代入口为模拟面试、AI 协作 | 裁剪 | 本轮 `navigation-shell.spec.ts` 逐条覆盖 11 个裁剪路由；上一版 `smoke.spec.ts` 断言 `/claims/drill` 渲染说明页；无独立组件单测 | 依赖后端 LLM 对话、评分契约与台账；替代：`/ai` 的 `interview_prep` + `/interview` 题库/复盘；完整深挖回桌面版 |
| **AI 协作** `/ai`（浏览器新增，侧栏） | 无后端；桌面类似能力分散在岗位分析、匹配、简历生成/润色、面试准备与助手中 | 页面标题「AI 协作」，统一页头、Card、Tag 与间距；五类固定工作流（界面：岗位分析/岗位匹配/简历生成/简历润色/面试准备；ID：`jd_analysis`、`job_match`、`resume_generate`、`resume_polish`、`interview_prep`）；「直连模型」与「手动协作」双模式（离线自动切手动、手动无需同意）；模型配置/记住或删除密钥/测试连接；首次直连或范围变化时「发送前确认」；脱敏 Prompt；解析/重新解析与失败原文保留；结果应用（保存到历史/创建新简历/写回所选字段/保存为题库）；「AI 历史记录」查看/单条删除/清空。详见 [browser-ai.md](browser-ai.md) | 新增 | 上一版单测 8 文件 108 项：`core/ai/__tests__/{prompt,parsing,transport,service,history,run}.test.ts`、`features/ai/__tests__/{aiRepository,AiPage}.test.tsx`（本轮 AI 逻辑未改；本轮 pages-library 定向 72 tests 含 AI 页面返工）。E2E：`ai.spec.ts` 2 项——「manual workflow: deep link, prompt, parse failure recovery, valid parse and history」「direct mode: remembered key, consent, mocked OpenAI request, 401 failure and key deletion」（mock OpenAI，无需真实密钥）；`smoke.spec.ts` 另渲染 `/ai` 路由 | 不替代桌面全部 AI：不做批量、流式、多轮助手、工具调用、自动投递/邮件草稿、语义检索与图片/语音识别；替代：固定五类单次任务 + 手动模式 |
| **搜索** `/search`（浏览器新增，侧栏 + 首页搜索卡入口） | 无后端；桌面为页头浮层 `/api/search` + 本地搜索 | 页面标题「搜索」，统一页头、Card、Tag 与间距；本地搜索当前数据集：岗位、简历、我的资料、投递进度、面试准备（题库）、面试经验、面试复盘、资料箱（按类别分组、每组有显示上限）；全部在浏览器内完成、不联网；匹配基本资料私密内容时只提示命中并隐藏具体值；支持 `?q=` 直达、清空关键词、空态/无结果/重试；只搜未删除记录（`deleted_at IS NULL`）；结果跳转对应页面；不跨数据集、不调用服务端搜索/RAG/助手 | 新增 | 上一版单测 20 项 + 后续 `searchSqlite.integration.test.ts`：`features/search/{SearchPage,searchRepository,searchQuery}.test.tsx/ts`（命中/无结果/空态/分组/私密隐藏/跳转）。E2E：`materials-search-data.spec.ts`「global search finds local records, deep-links filters and hides private profile values」、`cross-browser.spec.ts` 在 4 个非 Chromium 项目验证；本轮 pages-library 定向 72 tests 通过 | 不做服务端全文检索、助手语义检索与联网搜索；替代：本地搜索 + 各页筛选；完整搜索回桌面版 |
| **未知路径** `*` | — | 重定向到 `/` | 新增（SPA 兜底） | E2E（实测）：`smoke.spec.ts`「deep links survive a hard reload and unknown paths fall back to home」 | 防止空路由白屏；Pages 深链 404 处理见 [browser-pages-deployment.md](browser-pages-deployment.md) |

## 4. 「设置」页分区（`/settings`）

浏览器版「设置」只承担“本浏览器里的数据与版本”，不照搬桌面的十一个分组。页面结构对齐桌面设置页：`PageHeader`（标题「设置」+ 描述 + 右上「前往 AI 协作与密钥管理」）+ 顶部信息 Alert「当前浏览器是唯一的数据存放位置」+ 左侧目录（移动端为 `Select`）+ 右侧 antd Card；**所有分区仍在同一长页**，左侧目录按滚动高亮当前分区、点击平滑滚动。目录分组为「数据与迁移」（本地存储、数据集、全量备份、自动备份、恢复点）与「浏览器版」（版本与更新）。卡片顺序如下，文案/按钮以最终界面为准：

1. **顶部提示**：「当前浏览器是唯一的数据存放位置」（无账号/云同步；清理站点数据、无痕模式、设备故障、长期不用均可能丢数据；提示定期导出全量备份）；右上角按钮「前往 AI 协作与密钥管理」。
2. **本地存储与持久化**：显示浏览器估算的已用/配额与估算时间；状态「持久化存储：已获准 / 尚未申请 / 浏览器拒绝授予 / 当前浏览器不支持 / 读取状态失败」；按钮「申请持久化存储」（不支持或已获准时禁用）与「刷新估算」；申请结果以成功/警告/信息提示呈现。不提供清理缓存或站点数据的破坏性操作。保存状态显示在页头（尚无更改/正在保存…/已保存到本浏览器/保存失败）。
3. **数据集**：列表（名称、当前标记、大小、附件数、更新时间、内部 id）；「新建空数据集」「切换到此数据集」「重命名」「删除数据集」；删除弹窗写明范围并提供「删除数据集并保留恢复点」；最后一个数据集不可删（提示“这是最后一个数据集，不能删除”并禁用删除）；删除前自动建恢复点，删除当前数据集时自动切到剩余数据集。
4. **全量备份与迁移**：按钮「导出全量备份」「导入备份」；导入文件上限 **512 MB**（超过即拒绝，当前工作区不动）；选择后先「导入前确认」：备份格式、包结构（单数据库包/嵌套整包）、来源桌面版、建议最低桌面版、各数据集行数/附件数、全局配置摘要、是否含 API Key、凭据剥离计数、处理提示；导入方式默认「作为新数据集导入（推荐，不覆盖现有数据）」，仅单数据集包可选「替换当前数据集」且需勾选确认；「确认导入」后展示「导入结果」（新建或替换、每个数据集行数与附件、可「切换到导入的数据集」；替换时说明已保存恢复点）；「保留与兼容说明」告知桌面特有记录/未知字段/成员保留、旧 revision 需先在桌面 2.6.6 打开重导。
5. **自动备份到指定文件（增强能力）**：覆盖策略说明；浏览器不支持时提示改用「导出全量备份」手动下载；支持时按钮「选择目标文件并启用自动备份」「重新授权」「立即写入一次」「停用自动备份」；显示目标文件、写入权限（已授权/需要重新授权/已拒绝/不支持/读取权限失败/未启用）、上次成功写入、上次尝试、最近一次成功备份（手动下载/自动写入）、是否有尚未备份的更改、上次失败原因。**仅当应用打开、目标已选且授权有效时自动写入**（保存成功后延迟约 1.2 秒，启动时若已授权也会写一次；非后台定时任务）；覆盖前把上一代保存为「上一代自动备份」恢复点（仅保留最近一代，可下载）；重新授权/选择目标均由用户点击触发；停用会清除目标与授权。
6. **恢复点 + 备份历史**（同一卡片）：恢复点列表显示原因标签、名称、类型（可恢复快照/上一代备份文件）、创建时间、大小与范围说明；操作「恢复为新数据集」（弹窗可改新数据集名称，默认 `{name}（恢复 YYYY-MM-DD）`，恢复永远新建、不覆盖当前数据）、「下载上一代备份」、「删除恢复点」（确认后「永久删除恢复点」，不可撤销）；除「上一代自动备份」每次覆盖时更新为最新一代外，清理只由用户发起、无自动轮转。下方备份历史表格列：时间、方式（自动写入/手动下载）、详情（成功/失败、文件名、格式、数据集数、错误）、大小；只存元数据，不存包字节。
7. **版本与更新**：显示浏览器构建版本/commit、最新桌面正式发行版、最低兼容数据格式/最低桌面版；按钮「打开版本与更新面板」（打开版本抽屉）、「安装浏览器应用」（支持安装时）、「桌面版下载与 Release」；版本抽屉含「检查更新」「立即更新/稍后」与差异摘要，详见 [browser-pages-deployment.md](browser-pages-deployment.md)。

**不在设置页**：AI 服务配置、密钥记住/删除与同意管理在 `/ai`（顶部有入口）；主题切换（浅色 / 深色 / 跟随系统）在页头，不占设置分区，只写 `localStorage`、不请求 `/api/settings/global`；语言切换在页头（zh-CN / en-US）；自动投递/邮件/OCR/语音/代理/出网/通知/桌面更新安装等桌面设置项不搬。当前设置页没有独立“界面”分区。

## 5. 首发核心核对清单

| 首发核心 | 浏览器落点 | 是否覆盖 |
| --- | --- | --- |
| 资料 | `/profile` 我的资料（桌面资料页风格目录 + 卡片；13 个内置板块的条目读写；AI 脱敏投影） | 是 |
| 岗位 | `/jobs` 岗位广场（桌面式工具栏 + 表格；手工、粘贴 JD、JSON 导入、筛选、收藏筛选、软删恢复、`?job_id=` 深链） | 是 |
| 简历与导出、模板预览 | `/resumes` 简历中心（桌面式工具栏 + 表格；编辑、6 套内置模板、浏览器预览、HTML/MD/JSON 导出、打印/另存为 PDF、`?resume_id=` 深链） | 是 |
| 投递 / 历史 / 提醒 | `/apply` 裁剪（仅桌面说明页）；`/tracker` 求职进度（桌面式页头/指标带/Tabs）手工投递进度 + 状态历史 + 下一步 + 提醒；投递历史数据随备份保留 | 是（手工记录；自动投递不含） |
| 面试准备 / 记录 / 复盘 | `/interview` 模拟面试（统一页头/卡片）题库历史、真实面试记录、复盘；AI 准备在 `/ai` 的 `interview_prep` | 是 |
| 搜索 / 设置 / 附件 / 数据集 | `/search` 搜索（本地）；`/settings` 设置（左目录 + 长页：本地存储/数据集/全量备份/自动备份/恢复点/版本）；`/materials` 资料箱（附件上传下载删除） | 是 |
| AI 五类 | `/ai`：`jd_analysis`、`job_match`、`resume_generate`、`resume_polish`、`interview_prep`，API 直连 + 手动协作 | 是 |

## 6. 裁剪页面的数据去哪了

- 被裁剪页面只影响**入口与界面**。浏览器导入桌面全量包后，助手会话、邮件账户、投递/队列、知识库、事实台账、公司调研归档、模拟面试会话、外部简历、技能/MCP 等表原样存在于当前数据集的 SQLite 中；浏览器不读写，也不清理。
- 用浏览器“导出全量备份”再回桌面 2.6.6 导入，桌面版仍能看到这些数据。唯一被剥离的是凭据（模型 API Key、搜索/语音 Key、代理口令、邮箱授权凭据），邮箱账户恢复后需重新授权。
- 浏览器版对岗位、简历以外对象（投递记录、提醒、面试记录/复盘、题库、附件等）的删除是**显式确认后的真实删除**，不进桌面统一回收站；桌面版已存在的软删记录（`deleted_at` 非空）浏览器不会展示，也不会替用户恢复或清空。需要跨类型恢复时回桌面版。
- 从桌面版迁回浏览器时，如果旧数据里带着被裁剪页面的记录，浏览器不会因为“不认识”而拒绝导入——数据库校验只认 schema 与行数，不认页面是否实现；因此功能裁剪与数据兼容是两件事。
- 本轮界面融合返工只改入口、布局与共享组件，不改变上述数据保留规则；数据 schema、IndexedDB 版本、备份格式与内容、站点 origin 均未改动。

## 7. 测试与验证

### 7.1 分层

| 层 | 落点 | 覆盖 |
| --- | --- | --- |
| 领域纯函数 | `frontend/src/browser/domain/*.test.ts` | 资料条目解析、简历文档与 AI 文本脱敏、生成结果回填等 |
| 存储/备份/AI 内核 | `frontend/src/browser/core/**/*.test.ts` | 自动保存/回滚/配额、迁移与恢复点、ZIP 预检与导入矩阵、凭据剥离、全量往返、AI 配置/同意/prompt/解析/直连/历史、PWA/版本 metadata（本轮未改） |
| 页面/组件 | `frontend/src/browser/features/**/*.test.tsx`、`ui/*.test.tsx`；共享外壳/主题/首页 `frontend/src/features/{shell,theme}/**/*.test.tsx`、`frontend/src/pages/home/*.test.tsx` | 页面三态、CRUD、确认删除、跳转、错误文案、无障碍与窄屏；导航单一来源、首页共享组件、主题持久化 |
| 真实浏览器 E2E | `frontend/tests/browser/*.spec.ts`（10 个 spec：`smoke`、`profile-jobs`、`resumes-tracker-interview`、`materials-search-data`、`ai`、`pwa`、`cross-browser`，以及本轮新增 `scrolling`、`navigation-shell`、`home-shared`）；配置 `frontend/playwright.browser.config.ts` | 5 项目矩阵；Chromium 跑全量扩展旅程，Firefox/WebKit/Android/iPhone 跑 smoke + cross-browser；本轮新增 3 个 spec 在 `chromium-desktop` 与 `android-chrome` 运行，其余项目按门控跳过；详见 §7.2 |
| 更新保护与兼容专项 | `runtime/browser-update-safety.mjs` → `runtime/browser-verification-20261228-2320/update-safety-report.json`；`runtime/browser-desktop-roundtrip.mjs` + `verify_desktop_roundtrip.py` → 同目录 `browser-roundtrip-report.json`、`desktop-roundtrip-verification.json` | 上一版实测证据；本轮数据内核与备份格式未改，结论继续适用；完整数据迁移见 [数据迁移](browser-data-migration.md) |

### 7.2 本轮（界面融合返工）实测结果

- **单测**：导航 `browserNavigation.test.ts` 4 项；首页 `HomePage.test.tsx` 3 项（加载骨架/空态、数据态、保存事件刷新）；lead-owned 定向 27 files / 206 tests；pages-ops 99 tests；pages-library 72 tests；`cjkRatchet` 19 passed / 1 skipped。共享外壳/主题/首页/月历的桌面定向测试与桌面 AppShell 原有测试在 lead-owned 集合内通过。
- **E2E（`chromium-desktop` + `android-chrome`）**：
  - `scrolling.spec.ts`：**6 passed / 6 skipped / 0 failed**（`stage1-scroll-e2e-final.log`）。桌面 1366×768 滚轮、sticky 页头/侧栏、品牌回顶、设置/资料末尾 CTA；1024×600 紧凑侧栏；手机 390×844（CDP 真实触摸事件）与 844×390 横屏；导航与 Back/Forward 重置滚动。
  - `navigation-shell.spec.ts`：**4 passed / 4 skipped / 0 failed**（`stage2-shell-e2e-final.log`）。全量桌面入口与 9 个“仅桌面版”标签；11 个裁剪路由的页头标题与六段说明；主题切换/持久化/深色 token/无 `/api`；390 抽屉全量 21 项滚动到底与使用指南；844 横屏紧凑栏。
  - `home-shared.spec.ts`：**4 passed / 4 skipped / 0 failed**（`home-shared-e2e-rerun.log`）。空工作区（共享首达面板、0 计数、本地数据辅助卡）；导入数据驱动统计/提醒/月历/本地搜索/深链/备份导出；保存态刷新；390×844 无横向溢出。
- **真实滚动测量**：桌面 1366×768 滚轮后 `scrollTop` 265/339；手机 390×844 真实 CDP 触摸滑动 385/441；844×390 可滚动；设置/资料末尾 CTA 可达。
- **页面/移动端检查**：页面标题、角标、导航选中正确；390px 无整页横向溢出，宽表在自身容器内横向滚动；移动抽屉 21 项可滚动到底；手机设置目录为 `Select`；长设置页/资料页可滚动到底部；主题切深色后 `data-theme=dark`、卡片背景变化、刷新保留、无 `/api` 请求。
- **最终对照截图矩阵（r6，`screenshots-final-verified4/`）**：100 张、`errors.desktop=[]`、`errors.browser=[]`，`compare-report.json` 记录：1366×768 首页滚动 `scrollTop` 桌面 0→572 / 浏览器 0→720，1920×1080 桌面 0→181 / 浏览器 0→720，390×844 浏览器 0→357（内容高 3233、可视 683），844×390 桌面/浏览器 0→157；四个视口均无整页横向溢出（`docScrollWidth === innerWidth`）。手机浏览器页头在 390×844 的首页顶部、滚动后与设置底部均稳定为 161px（回顶按钮固定在标题行、不新增动作行）；桌面手机页头 217.4px、横屏桌面 125px / 浏览器 85px。
- **证据**：`runtime/browser-ui-remediation-20261229-f5d9687d/`；阶段截图与报告：`shots/baseline/`（含 `baseline-report.json`）、`shots/stage1/`、`shots/stage2/`、`shots/stage3-pages/`、`shots/pages-review/`、`shots/e2e-final-verified3/`；日志见上文。最终 `screenshots-final-verified4/` + `compare-report.json` 与线上 `pages-live/` + `pages-live-report.json` 以最终交付为准。
- **最终验证结果**：最终全量单测 `1303 个测试文件全部通过；10402 passed / 1 skipped / 0 failed（耗时 1257.07s；日志 unit-final-clean2.log，代码冻结后独占运行）`；最终全量 E2E `155 用例 = 47 passed / 108 skipped / 0 failed（日志 e2e-final-verified3.log；截图 shots/e2e-final-verified3/ 73 张）`；静态检查（build/format/lint/typecheck/audit）`全部通过：format:check、lint（0 errors，128 warnings）、typecheck、桌面 build、build:browser、pnpm audit（无已知漏洞）、结构守卫 17 passed、docs registry/PII`；最终提交 `be0b7252`（实现）+ `391b178e`（测试）+ 本文档提交（main HEAD）；Pages 部署 run见最终交付报告（`pages-live/pages-live-report.json`）；线上版本 `browser/browser-version.json`（部署后 commit 为本次 main HEAD）；线上实测 `pages-live/pages-live-report.json` 与最终交付报告（部署后实测）。

### 7.3 上一版交付基线（2026-12-29 初版，仅作历史对照）

- 全量单测：1301 文件 / 10390 passed / 1 skipped / 0 failed（`runtime/browser-verification-20261228-2320/unit-final2.log`）；全量 E2E：85 用例 = 33 passed / 52 skipped / 0 failed（`e2e-final2.log`）。
- 局部基线：存储/备份/迁移/凭据/格式/清单 11 文件 103 项；AI 8 文件 108 项；PWA/版本脚本 23 项 + PWA Vitest 52 项；页面/仓库 234 项快照。
- PWA 更新保护：`runtime/browser-update-safety.mjs` → `runtime/browser-verification-20261228-2320/update-safety-report.json`；脏数据阻止更新并保留 waiting worker，保存后应用更新、重载、数据保留。
- 浏览器 ↔ 桌面 2.6.6 往返：`runtime/browser-desktop-roundtrip.mjs` + `verify_desktop_roundtrip.py` → 同目录 `browser-roundtrip-report.json`、`desktop-roundtrip-verification.json`；HTTP 200、4 岗位、16 资料条目、3 附件 SHA-256 一致、凭据剥离；Stage A 原型证据在 `runtime/browser-stage-a-20261228-2120/`。
- 上一版证据目录与截图：`runtime/browser-verification-20261228-2320/`（`screenshots-final/`、`pages-live/`、`unit-final2.log`、`e2e-final2.log` 等）。不要与 `runtime/browser-ui-remediation-20261229-f5d9687d/` 混用。

### 7.4 代表性用例名

- 本轮 E2E：`scrolling.spec.ts` 的 6 项（1366×768 单主滚动区、设置/资料末尾 CTA、导航与 Back/Forward 重置滚动、1024×600、390×844 触摸滑动与抽屉、844×390 横屏）；`navigation-shell.spec.ts` 的 4 项（全量导航与仅桌面标签、主题持久化与深色 token、390 抽屉全量入口、844 紧凑栏）；`home-shared.spec.ts` 的 4 项（空工作区、导入数据驱动首页、保存态刷新、390 无横向溢出）。
- 上一版 E2E/备份/页面代表用例名保留在上一版交付记录中（`runtime/browser-verification-20261228-2320/` 与 git 历史）；本轮只改界面，不重写数据/备份用例名。

## 8. 遗留事项、部署状态与校准项

- **Pages 线上地址保持不变**：<https://magicapple123.github.io/ResumeForge/>。上一版（初版 UI）部署运行 [52338184891](https://github.com/magicapple123/ResumeForge/actions/runs/52338184891) 与 [52345077654](https://github.com/magicapple123/ResumeForge/actions/runs/52345077654) 是历史记录，不代表本轮界面；本轮部署 run见最终交付报告（`pages-live/pages-live-report.json`），线上版本为 `browser/browser-version.json`（部署后 commit 为本次 main HEAD），线上实测为 `pages-live/pages-live-report.json` 与最终交付报告（部署后实测），以最终交付报告为准。真实回滚演练未执行（仅保留方案）。
- **本轮数据兼容**：schema、IndexedDB 版本、备份格式与内容、站点 origin 均未改；线上页面仍可导入桌面 format 7 collection/单包；既有 2.6.6 数据格式 7 往返证据继续有效，本轮线上导入复核见最终交付报告；桌面往返沿用既有证据（本轮数据内核未改）。无新增依赖。
- **最终测试验证**：全量单测 `1303 个测试文件全部通过；10402 passed / 1 skipped / 0 failed（耗时 1257.07s；日志 unit-final-clean2.log，代码冻结后独占运行）`、全量 E2E `155 用例 = 47 passed / 108 skipped / 0 failed（日志 e2e-final-verified3.log；截图 shots/e2e-final-verified3/ 73 张）`、静态检查 `全部通过：format:check、lint（0 errors，128 warnings）、typecheck、桌面 build、build:browser、pnpm audit（无已知漏洞）、结构守卫 17 passed、docs registry/PII`、最终提交 `be0b7252`（实现）+ `391b178e`（测试）+ 本文档提交（main HEAD）。
- **截图/证据**：本轮证据在 `runtime/browser-ui-remediation-20261229-f5d9687d/`；最终对照截图 `screenshots-final-verified4/` + `compare-report.json`、E2E 截图 `shots/e2e-final-verified3/`、线上实测 `pages-live/` + `pages-live-report.json` 以最终交付为准。旧证据目录 `runtime/browser-verification-20261228-2320/` 保留为上一版基线。
- **文档登记**：`docs/doc-registry.json`、`docs/README.md`、`CHANGELOG.md` 本轮已同步更新。
- **真实设备/真实 provider**：iOS/Android 真机、真实模型服务商（CORS/限流/计费/真实 Key）、自动文件备份权限过期、各浏览器打印分页需人工验证；不把 Playwright 仿真写成真机结论。
- **已知校准项**：workflow 的 git tag 回退未过滤预发布（GH API 失败时可能取到预发布 tag）；`browserCommon.error.backupUnsupportedSchema` 对 1.x 包的措辞仍建议后续确认；`pages.yml` 不运行 E2E（仍只跑单测/格式/lint/typecheck/构建/产物校验）。
