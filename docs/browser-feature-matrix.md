# 浏览器版功能矩阵与裁剪清单

> 本文回答两件事：**桌面版每个页面在浏览器版变成了什么**，以及**哪些能力首发不做、用户去哪里替代**。范围以 2026-12-28 最终校准与 [browser-architecture.md](browser-architecture.md) 为准；界面文案与导航以最终落盘为准。实测结果以最终交付证据为准：E2E、PWA 更新保护、桌面往返均已实跑；最终 E2E **85 个用例 = 33 passed / 52 skipped / 0 failed**。已知边界（真实模型 provider/CORS、iOS/Android 真机、自动文件备份真实权限过期）逐条标注。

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
| **裁剪** | 浏览器内不做；原路由仍保留，渲染浏览器版说明页（`UnavailablePage`），不白屏、不静默跳回首页；侧栏不放入口 |
| **新增** | 桌面版没有独立页面，浏览器版新增的页面（`/ai`、`/search`） |

**通用裁剪原因**（后文逐条只写差异）：

1. 依赖桌面本地后端：FastAPI 服务、SQLite 桌面文件系统、导出/OCR/PDF 渲染管线、任务队列与 SSE。
2. 依赖桌面自动化或外部账号：CDP 专用浏览器、招聘站点适配器、IMAP/OAuth 邮箱同步、系统安全存储（DPAPI / Keychain / Secret Service）。
3. 依赖 Agent 编排：多轮助手、工具调用、写入提案、MCP、技能、联网研究、长任务/批量任务。
4. 首发优先保证“本地数据 + 备份往返 + 五类 AI + 核心求职资料”的闭环；其余能力在桌面版保留，数据随备份往返不丢。

**数据原则**：裁剪页面对应的桌面表（如邮箱账户、知识库、事实台账、助手会话、投递队列、模拟面试会话等）在浏览器导入后**原样留在 SQLite 中**，浏览器不改写、不删除；导出时整库带走。唯一会按安全规则改动的是凭据（见 [数据迁移 `4`](browser-data-migration.md)）。

## 2. 路由与侧栏总表

桌面路由表：`frontend/src/appRoutes.tsx`；桌面侧栏：`frontend/src/features/shell/navigationConfig.ts`（主区 + 资料区，部分模块可在设置里隐藏）。浏览器路由最终为：

- 核心：`/`、`/profile`、`/jobs`、`/resumes`、`/tracker`、`/interview`、`/ai`、`/materials`、`/search`、`/settings`
- 简化重定向：`/favorites` → `/jobs?favorite=1`；`/trash` → `/jobs?view=trash`
- 裁剪说明页：`/apply`、`/webform`、`/mail`、`/analytics`、`/research`、`/assistant`、`/knowledge`、`/skills`、`/claims`、`/claims/drill`、`/resumes/external`
- 其他路径（`*`）：重定向到 `/`

浏览器侧栏（已按当前实现顺序）：**工作台（/）→ 资料库（/profile）→ 岗位（/jobs）→ 简历（/resumes）→ 投递与提醒（/tracker）→ 面试准备（/interview）→ AI 协作（/ai）→ 附件与素材（/materials）→ 搜索（/search）→ 数据与设置（/settings）**。侧栏不显示被裁剪页面；不存在桌面版的“隐藏模块”设置。页头提供全站搜索、语言切换（zh-CN / en-US）、浏览器预览版构建标记（点击打开「版本与更新」）、保存状态与版本与更新入口；离线横幅显示在内容区顶部。当前数据集切换在侧栏底部（窄屏在导航抽屉）；侧栏底部还有「版本与更新」与「安装到桌面」（可用时）。当前版本未提供主题切换；如后续加入以界面为准。

桌面侧栏 19 项与浏览器的对应关系：

| 桌面侧栏项 | 桌面路由 | 桌面是否必显 | 浏览器去向 |
| --- | --- | --- | --- |
| 首页 | `/` | 是 | 工作台（保留并适配） |
| 岗位广场 | `/jobs` | 是 | 岗位（保留并适配） |
| 简历中心 | `/resumes` | 是 | 简历（保留并适配） |
| 投递台 | `/apply` | 是 | 裁剪（说明页） |
| 网申填表 | `/webform` | 否 | 裁剪（说明页） |
| 邮件 | `/mail` | 是 | 裁剪（说明页） |
| 求职进度 | `/tracker` | 否 | 投递与提醒（保留并适配） |
| 模拟面试 | `/interview` | 否 | 面试准备（保留并适配，剪掉模拟对话/语音） |
| 求职助手 | `/assistant` | 否 | 裁剪（说明页）；五类固定 AI 工作流去 `/ai` |
| 设置 | `/settings` | 是 | 数据与设置（保留并适配） |
| 我的资料 | `/profile` | 是 | 资料库（保留并适配） |
| 收藏夹 | `/favorites` | 否 | 简化：重定向 `/jobs?favorite=1` |
| 资料箱 | `/materials` | 否 | 简化：附件与素材（只做上传/下载/删除） |
| 知识库 | `/knowledge` | 否 | 裁剪（说明页） |
| 工作台（技能/版式/MCP） | `/skills` | 否 | 裁剪（说明页）；模板在 `/resumes` 内置 6 套 |
| 公司调研 | `/research` | 否 | 裁剪（说明页） |
| 求职统计 | `/analytics` | 否 | 裁剪（说明页） |
| 事实台账 | `/claims` | 否 | 裁剪（说明页） |
| 回收站 | `/trash` | 否 | 简化：重定向 `/jobs?view=trash`；简历在简历页“已删除”视图恢复 |

不在侧栏的桌面子页：`/resumes/external`（外部简历）→ 裁剪；`/claims/drill`（面试深挖 / 事实核对）→ 裁剪。桌面版通过设置隐藏的模块只是收起入口；浏览器版是固定导航，裁剪路由仍可直接访问并看到说明页。

裁剪路由统一渲染 `ui/UnavailablePage.tsx`：标题为对应桌面页面名（如“投递台”“技能库”“公司与岗位调研”“面试演练”），说明“这个桌面页面在浏览器版暂未提供”，列出「打开 AI 协作」与核心替代入口（岗位列表与回收站、简历中心、投递与提醒、面试准备与复盘、附件与素材、数据与备份）以及「回到工作台」；不白屏、不静默回首页。

## 3. 功能矩阵

> “验证测试”列：`实测` 表示已有可核对的运行证据（文件名 + 用例名/覆盖范围）；`未单独覆盖` 表示共用实现或仅由相关流程覆盖、没有独立用例。单测落在 `frontend/src/browser/**/*.test.ts(x)`（Vitest），E2E 落在 `frontend/tests/browser/*.spec.ts`（Playwright，配置 `frontend/playwright.browser.config.ts`）；**最终全量单测（2026-12-29）**：`pnpm run test` → **1301 个测试文件全部通过；10390 passed / 1 skipped / 0 failed**（耗时 1619.11s；日志 `runtime/browser-verification-20261228-2320/unit-final2.log`）；`vitest run src/browser` → 51 files / 524 tests passed。

| 桌面页面 / 入口 | 依赖的后端服务 / API | 浏览器处理方式 | 状态 | 验证测试 | 裁剪原因与替代方式 |
| --- | --- | --- | --- | --- | --- |
| **首页** `/`（主区第一项） | `/api/stats`、`/api/analytics`、`/api/reminders`、`/api/notifications`、岗位/简历列表；analytics、reminder、assistant task 服务 | 工作台：首次进入弹出「开始使用浏览器版前，请先了解」说明（勾选「我已阅读并理解以上说明，开始使用空白工作区」后点「了解并开始使用」；可从首页「查看首次使用说明」重开）；「数据只保存在当前浏览器」提示；全站搜索；「快速开始」（AI 协作/岗位/简历/资料库）；「工作区概览」6 项计数（资料条目、在架岗位、在用简历、投递记录、待办提醒、附件）；「近期提醒」（最多 5 条，跳 `/tracker`）；「备份与数据安全」（立即导出全量备份/管理备份与恢复点 + 未备份/有新更改提示）；「浏览器存储」（估算占用、持久化状态、管理本地数据）；「浏览器预览版」版本卡（查看版本与主要差异）。不放服务端待办、通知中心、后台任务卡与助手面板 | 保留并适配 | E2E（实测）：`smoke.spec.ts`「boots under /ResumeForge/, accepts onboarding and serves the PWA manifest」与「deep links survive a hard reload and unknown paths fall back to home」；`pwa.spec.ts` 离线/重载/完整重启持久化、安装提示与版本抽屉。无独立 HomePage 单测 | 服务端统计/通知/后台任务/助手依赖后端编排，不搬；替代：本地工作区概览 + 近期提醒 + 备份/存储状态 + 各核心页 |
| **我的资料** `/profile`（资料区首项；浏览器页名「资料库」） | `/api/profile/workspace`、`/api/profile/sections`、`/api/profile/groups`、`/api/profile/current-group`、`/api/profile/current/projection`、`/api/profile`、`/api/materials`；`profile/*` 服务 | 资料库：读写 `profile_entry` 的 13 个内置板块条目（`basic_info`、`summary` 单条，其余板块多条目）；按分区保存（只写有修改的条目）、新增/删除条目、删除确认、未保存修改计数、保存失败重试、`#profile-section-<key>` 深链；支持照片上传/更换/移除（PNG/JPEG/WebP、≤2 MB，存为 data URL；桌面引用的照片只提示无法预览，不自动改写）；AI 生成读取脱敏投影。**不显示/编辑桌面自定义分区与额外字段、方案管理、网申资料视图、照片裁剪与旧库升级**（导入的自定义数据原样保留；界面会提示回桌面使用） | 保留并适配 | 已通过（单测，22:15 快照 34 项）：`features/profile/{ProfilePage,ProfilePhotoField}.test.tsx`、`profileModel.test.ts`、`repository.test.ts`（分区保存/删除确认/未保存计数/照片校验与降级/深链/失败重试）。E2E（实测）：`profile-jobs.spec.ts`「profile entries, photo and deep links persist across a reload」；`cross-browser.spec.ts` 在 Firefox/WebKit/Android/iPhone 仿真复测资料保存、重载与可编辑 | 桌面“当前方案/管理方案、自建板块与字段、网申资料、照片裁剪、旧库升级提示”是桌面专属交互；替代：资料条目与自定义数据迁移到桌面版后继续使用；数据不丢 |
| **岗位广场** `/jobs`（主区） | `/api/jobs`（CRUD/搜索/筛选/收藏/软删与恢复）、`/api/jobs/import/from-url`、`/api/jobs/{id}/analysis`、`/api/jobs/{id}/match-analysis`、`/api/candidate-jobs`、`/api/collect`、`/api/favorites`；`job/*`、`jd/*`、`text_extraction` 等 | 岗位：列表/详情/新建/编辑；「导入岗位」含「JSON 批量导入」（单对象或数组；字段 `title`、`company`、`location`、`salary`、`job_type`、`status`、`description`、`requirements`、`additional_info`、`source_url`、`origin_source`、`note`、`favorite`；逐条校验并报告跳过原因）与「粘贴 JD 文本」（JD 原文入岗位描述，录入方式记为“粘贴文本识别”）；搜索（`?q=` 覆盖标题/公司/地点/描述/要求/备注，LIKE 转义）与状态/类型/「只看收藏」（`?status=`/`?job_type=`/`?favorite=1`）筛选；列表按更新时间倒序、最多显示最近 500 条并提示截断；收藏/取消收藏；「回收站」视图（`?view=trash`）恢复/「返回在用岗位」；删除为软删；`/favorites` 重定向 `?favorite=1`；详情为只读，保留岗位备注图数量、仅投递队列岗位（`queue_only` 显示「仅投递队列」标记、不隐藏）等桌面数据并提示保留；「AI 解读」「AI 匹配」分别跳转 `/ai?workflow=jd_analysis&jobId=<id>` 与 `/ai?workflow=job_match&jobId=<id>` | 保留并适配 | 已通过（单测，22:15 快照 41 项）：`features/jobs/{JobsPage,repository,importJobs,jobFields}`（CRUD、文本/JSON 导入及跳过原因、筛选、收藏、软删恢复、`?view=trash`、AI 入口深链）。E2E（实测）：`profile-jobs.spec.ts`「job create, favorite, filter, JSON import, soft delete, trash restore and AI deep link」；`cross-browser.spec.ts` 复测岗位新建、重载与列表 | 裁剪：CSV 导入导出、链接/官网采集、截图/文档 OCR、多岗位自动拆分、批量采集、AI 对比选岗、ATS 检查、投递队列、备选岗位、备注图片编辑（导入的 `note_images`/关键词/分析缓存只读保留）。原因：依赖后端解析/采集与浏览器自动化。替代：手工/粘贴文本/JSON 导入；复杂解析与采集回桌面版；AI 解读与匹配去 `/ai` |
| **简历中心** `/resumes`（主区；浏览器页名「简历」） | `/api/resumes`、`/api/resume-templates`、`/api/resumes/{id}/export`、`/api/resumes/.../layout`、`/api/ats`、`/api/ai-tasks`；`resume/*`、PDF/DOCX 导出管线 | 简历：列表/搜索；「新建简历」（正文按资料库当前内容生成，保存后可编辑）；「AI 生成」跳 `/ai?workflow=resume_generate`（可带 `jobId`），「AI 润色」跳 `/ai?workflow=resume_polish&resumeId=<id>`；卡片操作「预览」「导出」「编辑」「删除」「恢复」；编辑器改标题/关联岗位/模板/语言（只影响导出语言与小节标题，不翻译正文）/备注与正文条目（v2 结构：小节、条目、要点/段落、隐藏、删减；旧版结构正文只读、可导出原 JSON）；6 套内置模板 经典/现代/精简/优雅/极简/学术（`classic`/`modern`/`compact`/`elegant`/`minimal`/`scholar`，旧模板按经典呈现并提示改用内置模板）；「预览与导出」：预览、打印 / 另存为 PDF（浏览器打印对话框）、导出 HTML / Markdown / JSON；删除为移入回收站（页内「已删除」视图可恢复） | 保留并适配 | 已通过（单测，22:15 快照 24 项）：`features/resumes/__tests__/{ResumesPage,repository,exportResume}`（新建/编辑/旧结构只读/预览/打印/三种导出/软删恢复/草稿）。E2E（实测）：`resumes-tracker-interview.spec.ts`「resume generation, structured edit, preview, exports, print, soft delete and AI polish link」；`cross-browser.spec.ts` 复测新建、预览与重载 | 裁剪：桌面精确 PDF 引擎（分页、字体嵌入、水印、批量导出）、排版滑杆/文档模式/版式诊断/智能排版、自动翻译与双语变体、版本对比/命名版本、外部简历、交付存档重放、批量导出/投递。原因：需要后端排版与导出管线。替代：6 套内置模板 + 浏览器打印/另存为 PDF + HTML/MD/JSON 下载；精细排版与精确 PDF 回桌面版 |
| **外部简历** `/resumes/external`（简历中心子页，不在侧栏） | `/api/external-resumes`、`/api/external-resumes/.../recognize`、`.../edits`、`.../quality`、`.../suggestions`；`external_resume_*` 服务 | 说明页（UnavailablePage）；说明页可返回工作台或打开 AI 协作（文案见 `browserCommon.unavailable.*`） | 裁剪 | E2E（实测）：`smoke.spec.ts`「renders every retained route and the trimmed-route explanation page」直接访问 `/resumes/external` 并断言说明页；无独立组件单测 | 依赖后端 PDF 解析/OCR、可重排副本与历史版本、投递与匹配联动；替代：桌面版；数据随备份保留 |
| **投递台** `/apply`（主区） | `/api/apply`、`/api/collect`、`/api/candidate-jobs`、`/api/login-status`；`services/apply/*`、`sites/*`、`browser/*`（CDP） | 说明页（UnavailablePage），不静默回首页 | 裁剪 | E2E（实测）：`smoke.spec.ts` 同用例断言 `/apply` 渲染说明页并显示「回到工作台」；无独立组件单测 | 依赖后端投递队列、招聘站点适配器与专用浏览器自动化；替代：`/tracker` 手工记录投递进度与提醒；岗位匹配用 `/ai` 的 `job_match`；完整投递回桌面版 |
| **网申填表** `/webform`（主区，可隐藏） | `/api/webform`、`/api/ocr`；`services/webform/*`、CDP 专用浏览器 | 说明页（UnavailablePage） | 裁剪 | 统一 `UnavailablePage` 渲染；E2E 实测覆盖 `/apply`、`/claims/drill`、`/resumes/external`（`smoke.spec.ts`），本路径未单独断言；无独立组件单测 | 依赖后端表单引擎、字段映射与专用浏览器读写页面；替代：桌面版；可把网申资料保留在资料库文本中手工复制 |
| **邮件** `/mail`（主区） | `/api/mail`；IMAP/OAuth、系统安全存储（DPAPI/Keychain/Secret Service）、附件缓存与 AI 草稿 | 说明页（UnavailablePage） | 裁剪 | 统一 `UnavailablePage` 渲染；E2E 实测覆盖 `/apply`、`/claims/drill`、`/resumes/external`（`smoke.spec.ts`），本路径未单独断言；无独立组件单测 | 依赖后端邮箱同步、授权凭据与云端邮件服务；浏览器无账号/云同步且备份会剥离邮件凭据。替代：桌面版；导入的邮箱账户保留但恢复后状态为 `reauth_required` |
| **求职进度** `/tracker`（主区，可隐藏） | `/api/tracker`、`/api/reminders`、`/api/followups`、`/api/notifications`；`tracker.py`、`reminder_service.py` | 投递与提醒：页签「投递进度」「提醒」。投递进度：添加/编辑/删除、搜索、状态筛选、阶段说明、投递日期、状态日期、下一步/日期、渠道、链接、备注、关联岗位/简历（保存简历标题快照）、状态历史抽屉、快捷改状态（记为今天并写入历史）；状态为已投递/筛选中/测评/笔试/面试/已录用/已结束/待确认。提醒：新增/编辑/删除、标记完成/恢复待办、按状态筛选；类型含面试/测评笔试截止/催 HR 回复/其他，可关联投递/岗位/简历。**提醒只在本页与工作台汇总显示，不发送浏览器通知或系统提醒**；删除投递记录会同时删除其状态历史，关联提醒保留但解除关联。不做自动投递、邮件回读、投递队列与自动跟进巡检 | 保留并适配 | 已通过（单测，22:15 快照 41 项）：`features/tracker/{TrackerPage,repository,trackerUtils}`（投递 CRUD/重复校验/状态历史/快捷改状态/关联快照、提醒增改删/完成/恢复/到期状态、删除确认）。E2E（实测）：`resumes-tracker-interview.spec.ts`「tracker records, status history, reminders and completion」；`cross-browser.spec.ts` 复测投递记录新建 | 裁剪：自动投递、队列、邮件生成/回读进度、跟进巡检通知、路线图分析等后端编排；替代：本地手工记录与提醒（仅页内可见）；桌面版保留自动化；AI 准备下一步可去 `/ai` |
| **模拟面试** `/interview`（主区，可隐藏；浏览器页名「面试准备与复盘」） | `/api/interview`（会话、作答、流式、结束报告）、`/api/interview-experiences`、`/api/interview/questions/review`；题库/复盘/面经服务 | 三个页签：**面试准备**（题库历史 `question_bank_record`，固定三类题组 基础题/项目深挖题/反问HR题；「新建准备集」手工维护，或保存来自 `/ai` 的 `interview_prep` 结果；查看/编辑/删除）、**面试记录**（`interview_experience`：标题、公司、岗位、关联岗位、日期、轮次、难度、标签、被问到的问题、正文）、**面试复盘**（`interview_review_record`：被问问题、重点问题、答题框架、关键要点、可能追问、容易踩坑；已有优化建议只读原样保留）；「AI 面试准备」按钮跳转 `/ai?workflow=interview_prep&jobId=<id>`（未选岗位时只带 workflow）。全部本地；删除为永久删除并说明范围 | 保留并适配 | 已通过（单测，22:15 快照 49 项）：`features/interview/__tests__/{InterviewPage,repository,helpers}`（三类题组、准备集/记录/复盘 CRUD、关联与日期、删除确认）。E2E（实测）：`resumes-tracker-interview.spec.ts`「interview prep, experience record and review CRUD」；`cross-browser.spec.ts` 复测面试记录新建 | 裁剪：模拟面试对话、流式作答、实时追问、语音/摄像头、评分报告生成、面经联网/助手联动。原因：需后端编排/流式/媒体权限。替代：AI 准备题库 + 手工记录 + 人工复盘；完整模拟回桌面版；桌面模拟会话记录保留在库中 |
| **求职助手** `/assistant`（主区，可隐藏；含投投悬浮球） | `/api/assistant*`（会话、消息、流式、工具、写入提案、权限与记忆、技能、联网搜索、任务卡）；助手工具注册表 | 说明页（UnavailablePage）；不提供投投悬浮球与多轮助手 | 裁剪 | 统一 `UnavailablePage` 渲染；E2E 实测覆盖 `/apply`、`/claims/drill`、`/resumes/external`（`smoke.spec.ts`），本路径未单独断言；无独立组件单测 | 依赖多轮 Agent 编排、工具调用、写入确认、MCP/技能与联网；替代：`/ai` 五类固定工作流（API 直连/手动协作）；完整助手回桌面版 |
| **设置** `/settings`（主区末位；浏览器页名「数据与设置」） | `/api/settings*`、`/api/settings/datasets*`、`/api/backups*`、`/api/system`、`/api/update`；`settings_service.py`、`data_backup/*`、`update_check.py` | “数据与设置”页：见 §4；顶部有「前往 AI 协作与密钥管理」入口。AI 配置与密钥管理只在 `/ai` | 保留并适配 | 已通过（单测/内核）：core 11 文件 103 项（22:20）与 PWA/版本 52 项；页面无独立 settings 单测。E2E（实测）：`smoke.spec.ts` 渲染 `/settings`；`materials-search-data.spec.ts`「datasets, backup export, new/replace import, recovery point and rejection without data loss」；`pwa.spec.ts` 离线/重启与版本抽屉；独立脚本 `runtime/browser-update-safety.mjs` 验证更新保护 | 桌面设置中的 AI 模型/搜索/代理/出网/语音/通知/更新安装等不搬；替代：AI 配置在 `/ai`；运行时更新由浏览器版 PWA 更新提示承担；桌面更新仍用桌面版 |
| **收藏夹** `/favorites`（资料区，可隐藏） | `/api/favorites`、`/api/jobs`、`/api/resumes`、`/api/external-resumes`；`favorites_resumes.py` | 重定向到 `/jobs?favorite=1`：岗位列表的收藏筛选视图；不提供简历/外部简历收藏页签 | 简化改造 | 已覆盖：岗位页收藏筛选（`JobsPage.test.tsx`）；E2E（实测）：`smoke.spec.ts` 断言 `/favorites` 重定向 `/jobs?favorite=1` | 桌面收藏夹混合岗位、内部简历、外部简历；浏览器只保留岗位收藏筛选（与岗位页收藏字段共用）。替代：桌面版查看简历/外部简历收藏；数据保留 |
| **资料箱** `/materials`（资料区，可隐藏；浏览器页名「附件与素材」） | `/api/materials`、`/api/user-files`、`/api/attachments`、OCR/文本提取；`materials.py`、`user_files` | 只管理当前数据集的 `user_file` 记录与浏览器内原件（含桌面导入的附件、岗位备注图、个人照片副本、助手附件等各类来源）：上传（单个 ≤25 MB、不能为空、内容相同去重）、按文件名筛选、下载、删除；删除带范围说明并同时删除 `user_file` 行与原件；若还有其它记录指向同一原件，本次只删记录、保留原件；删除被桌面简历/记录引用的附件时提示桌面回导可能缺引用；支持清理无对应记录的「待清理的附件原件」。不重建桌面资料卡片、链接/笔记卡片、OCR 文本提取与知识卡片 | 简化改造 | 已通过（单测）：`features/materials/{repository,naming,format}.test.ts` 与 `MaterialsPage.test.tsx`（上传/下载/删除/共享原件/孤立原件等）。E2E（实测）：`materials-search-data.spec.ts`「materials upload, download, search and deletion」；`cross-browser.spec.ts` 在 4 个非 Chromium 项目复测附件上传 | 桌面资料箱是卡片+附件+OCR+助手引用的复合对象；浏览器只做 `user_file` 附件字节管理，避免半套卡片模型；替代：资料卡片、OCR、知识沉淀回桌面版；附件随全量备份往返（`user_files`） |
| **知识库** `/knowledge`（资料区，可隐藏） | `/api/knowledge`；`knowledge_service.py`、FTS 表 | 说明页（UnavailablePage） | 裁剪 | 统一 `UnavailablePage` 渲染；E2E 实测覆盖 `/apply`、`/claims/drill`、`/resumes/external`（`smoke.spec.ts`），本路径未单独断言；无独立组件单测 | 依赖桌面知识条目编辑/Markdown 渲染/助手引用/研究归档；替代：桌面版；数据（`knowledge_entry`、FTS 影子表）随备份保留 |
| **工作台** `/skills`（资料区，可隐藏；技能/版式/MCP） | `/api/assistant/skills`、`/api/mcp`、版式/主题设置接口；`assistant_skills.py`、`mcp/*` | 说明页（UnavailablePage）；浏览器不提供自制技能、MCP、版式参数滑杆与自定义模板 | 裁剪 | 统一 `UnavailablePage` 渲染；E2E 实测覆盖 `/apply`、`/claims/drill`、`/resumes/external`（`smoke.spec.ts`），本路径未单独断言；无独立组件单测 | 依赖后端技能安装/MCP 连接与桌面版式系统；替代：简历页内置 6 套模板与有限字段编辑；完整版式和技能/MCP 回桌面版 |
| **公司调研** `/research`（资料区，可隐藏） | `/api/research`；`company_research.py`、联网抓取/搜索、LLM 简报 | 说明页（UnavailablePage） | 裁剪 | 统一 `UnavailablePage` 渲染；E2E 实测覆盖 `/apply`、`/claims/drill`、`/resumes/external`（`smoke.spec.ts`），本路径未单独断言；无独立组件单测 | 依赖后端联网抓取、搜索与引用简报，浏览器直连模型无法安全抓取公司资料；替代：`/ai` 的 `jd_analysis` 只基于用户提供的岗位文本做解读（不等于公司调研）；桌面版完整调研；数据保留 |
| **求职统计** `/analytics`（资料区，可隐藏） | `/api/analytics`、`/api/stats`；analytics 服务 | 说明页（UnavailablePage） | 裁剪 | 统一 `UnavailablePage` 渲染；E2E 实测覆盖 `/apply`、`/claims/drill`、`/resumes/external`（`smoke.spec.ts`），本路径未单独断言；无独立组件单测 | 依赖后端聚合报表与简历健康度；替代：`/tracker` 查看手工进度记录；完整看板回桌面版；数据保留 |
| **事实台账** `/claims`（资料区，可隐藏） | `/api/claims`；`claims.py`、`claim_draft.py` | 说明页（UnavailablePage）；浏览器 AI 不读取 `claim` 表 | 裁剪 | 统一 `UnavailablePage` 渲染；E2E 实测覆盖 `/apply`、`/claims/drill`、`/resumes/external`（`smoke.spec.ts`），本路径未单独断言；无独立组件单测 | 依赖后端台账草拟、确认状态与生成准入；浏览器首发无台账工作流，AI 仅基于岗位/简历/资料/选段；替代：桌面版；数据保留 |
| **回收站** `/trash`（资料区末项，可隐藏） | `/api/trash`；24 类软删注册表 | 重定向 `/jobs?view=trash`：只展示岗位软删列表并支持恢复；简历的软删在 `/resumes` 的“已删除”视图恢复；投递记录、提醒、面试记录/复盘、题库、附件等为带范围说明的确认后直接删除，不进全局回收站 | 简化改造 | 已覆盖：`JobsPage.test.tsx`（软删/恢复/`?view=trash`）、`ResumesPage.test.tsx`（移入回收站/恢复/`?view=trash`）；E2E（实测）：`smoke.spec.ts` 断言 `/trash` 重定向 `/jobs?view=trash`，`profile-jobs.spec.ts` 覆盖岗位软删与回收站恢复 | 桌面 24 类统一回收站需要每类页面与恢复动作；浏览器首发把可恢复范围收敛为岗位与简历，其余显式确认删除；桌面其它软删记录保留在库中但浏览器不展示，可回桌面恢复。替代：岗位页/简历页内恢复 |
| **面试深挖 / 事实核对** `/claims/drill`（子页，不在侧栏） | `/api/drill`；`drill/*`、LLM 追问/评分 | 说明页（UnavailablePage） | 裁剪 | E2E（实测）：`smoke.spec.ts` 断言 `/claims/drill` 渲染说明页；无独立组件单测 | 依赖后端 LLM 对话、评分契约与台账；替代：`/ai` 的 `interview_prep` + `/interview` 题库/复盘；完整深挖回桌面版 |
| **AI 协作** `/ai`（浏览器新增，侧栏） | 无后端；桌面类似能力分散在岗位分析、匹配、简历生成/润色、面试准备与助手中 | 五类固定工作流（界面：岗位分析/岗位匹配/简历生成/简历润色/面试准备；ID：`jd_analysis`、`job_match`、`resume_generate`、`resume_polish`、`interview_prep`）；「直连模型」与「手动协作」双模式（离线自动切手动、手动无需同意）；模型配置/记住或删除密钥/测试连接；首次直连或范围变化时「发送前确认」；脱敏 Prompt；解析/重新解析与失败原文保留；结果应用（保存到历史/创建新简历/写回所选字段/保存为题库）；「AI 历史记录」查看/单条删除/清空。详见 [browser-ai.md](browser-ai.md) | 新增 | 已通过（单测，8 文件 108 项）：`core/ai/__tests__/{prompt,parsing,transport,service,history,run}.test.ts`、`features/ai/__tests__/{aiRepository,AiPage}.test.tsx`。E2E（实测，Chromium）：`ai.spec.ts` 2 项——「manual workflow: deep link, prompt, parse failure recovery, valid parse and history」「direct mode: remembered key, consent, mocked OpenAI request, 401 failure and key deletion」（mock OpenAI，无需真实密钥）；`smoke.spec.ts` 另渲染 `/ai` 路由 | 不替代桌面全部 AI：不做批量、流式、多轮助手、工具调用、自动投递/邮件草稿、语义检索与图片/语音识别；替代：固定五类单次任务 + 手动模式 |
| **搜索** `/search`（浏览器新增，侧栏 + 页头/首页搜索入口） | 无后端；桌面为页头浮层 `/api/search` + 本地搜索 | 本地搜索当前数据集：岗位、简历、资料库、投递进度、面试准备（题库）、面试经验、面试复盘、附件与素材（按类别分组、每组有显示上限）；全部在浏览器内完成、不联网；匹配基本资料私密内容时只提示命中并隐藏具体值；支持 `?q=` 直达、清空关键词、空态/无结果/重试；只搜未删除记录（`deleted_at IS NULL`）；结果跳转对应页面；不跨数据集、不调用服务端搜索/RAG/助手 | 新增 | 已通过（单测，22:15 快照 20 项 + 后续 `searchSqlite.integration.test.ts`）：`features/search/{SearchPage,searchRepository,searchQuery}.test.tsx/ts`（命中/无结果/空态/分组/私密隐藏/跳转）。E2E（实测）：`materials-search-data.spec.ts`「global search finds local records, deep-links filters and hides private profile values」；`cross-browser.spec.ts` 在 4 个非 Chromium 项目验证搜索页 | 不做服务端全文检索、助手语义检索与联网搜索；替代：本地搜索 + 各页筛选；完整搜索回桌面版 |
| **未知路径** `*` | — | 重定向到 `/` | 新增（SPA 兜底） | E2E（实测）：`smoke.spec.ts`「deep links survive a hard reload and unknown paths fall back to home」 | 防止空路由白屏；Pages 深链 404 处理见 [browser-pages-deployment.md](browser-pages-deployment.md) |

## 4. “数据与设置”页分区（`/settings`）

浏览器版「数据与设置」只承担“本浏览器里的数据与版本”，不照搬桌面的十一个分组。当前实现（卡片顺序）如下，文案/按钮以最终界面为准：

1. **顶部提示**：「当前浏览器是唯一的数据存放位置」（无账号/云同步；清理站点数据、无痕模式、设备故障、长期不用均可能丢数据；提示定期导出全量备份）；右上角按钮「前往 AI 协作与密钥管理」。
2. **本地存储与持久化**：显示浏览器估算的已用/配额与估算时间；状态「持久化存储：已获准 / 尚未申请 / 浏览器拒绝授予 / 当前浏览器不支持 / 读取状态失败」；按钮「申请持久化存储」（不支持或已获准时禁用）与「刷新估算」；申请结果以成功/警告/信息提示呈现。不提供清理缓存或站点数据的破坏性操作。保存状态显示在页头（尚无更改/正在保存…/已保存到本浏览器/保存失败）。
3. **数据集**：列表（名称、当前标记、大小、附件数、更新时间、内部 id）；「新建空数据集」「切换到此数据集」「重命名」「删除数据集」；删除弹窗写明范围并提供「删除数据集并保留恢复点」；最后一个数据集不可删（提示“这是最后一个数据集，不能删除”并禁用删除）；删除前自动建恢复点，删除当前数据集时自动切到剩余数据集。
4. **全量备份与迁移**：按钮「导出全量备份」「导入备份」；导入文件上限 **512 MB**（超过即拒绝，当前工作区不动）；选择后先「导入前确认」：备份格式、包结构（单数据库包/嵌套整包）、来源桌面版、建议最低桌面版、各数据集行数/附件数、全局配置摘要、是否含 API Key、凭据剥离计数、处理提示；导入方式默认「作为新数据集导入（推荐，不覆盖现有数据）」，仅单数据集包可选「替换当前数据集」且需勾选确认；「确认导入」后展示「导入结果」（新建或替换、每个数据集行数与附件、可「切换到导入的数据集」；替换时说明已保存恢复点）；「保留与兼容说明」告知桌面特有记录/未知字段/成员保留、旧 revision 需先在桌面 2.6.6 打开重导。
5. **自动备份到指定文件（增强能力）**：覆盖策略说明；浏览器不支持时提示改用「导出全量备份」手动下载；支持时按钮「选择目标文件并启用自动备份」「重新授权」「立即写入一次」「停用自动备份」；显示目标文件、写入权限（已授权/需要重新授权/已拒绝/不支持/读取权限失败/未启用）、上次成功写入、上次尝试、最近一次成功备份（手动下载/自动写入）、是否有尚未备份的更改、上次失败原因。**仅当应用打开、目标已选且授权有效时自动写入**（保存成功后延迟约 1.2 秒，启动时若已授权也会写一次；非后台定时任务）；覆盖前把上一代保存为「上一代自动备份」恢复点（仅保留最近一代，可下载）；重新授权/选择目标均由用户点击触发；停用会清除目标与授权。
6. **恢复点 + 备份历史**（同一卡片）：恢复点列表显示原因标签、名称、类型（可恢复快照/上一代备份文件）、创建时间、大小与范围说明；操作「恢复为新数据集」（弹窗可改新数据集名称，默认 `{name}（恢复 YYYY-MM-DD）`，恢复永远新建、不覆盖当前数据）、「下载上一代备份」、「删除恢复点」（确认后「永久删除恢复点」，不可撤销）；除「上一代自动备份」每次覆盖时更新为最新一代外，清理只由用户发起、无自动轮转。下方备份历史表格列：时间、方式（自动写入/手动下载）、详情（成功/失败、文件名、格式、数据集数、错误）、大小；只存元数据，不存包字节。
7. **版本与更新**：显示浏览器构建版本/commit、最新桌面正式发行版、最低兼容数据格式/最低桌面版；按钮「打开版本与更新面板」（打开版本抽屉）、「安装浏览器应用」（支持安装时）、「桌面版下载与 Release」；版本抽屉含「检查更新」「立即更新/稍后」与差异摘要，详见 [browser-pages-deployment.md](browser-pages-deployment.md)。

**不在设置页**：AI 服务配置、密钥记住/删除与同意管理在 `/ai`（顶部有入口）；自动投递/邮件/OCR/语音/代理/出网/通知/桌面更新安装等桌面设置项不搬。当前设置页没有独立“界面”分区，语言切换在页头（zh-CN / en-US）；当前未提供主题切换，如后续加入以界面为准。

## 5. 首发核心核对清单

| 首发核心 | 浏览器落点 | 是否覆盖 |
| --- | --- | --- |
| 资料 | `/profile` 资料库（13 个内置板块的条目读写；AI 脱敏投影） | 是 |
| 岗位 | `/jobs` 岗位（手工、粘贴 JD、JSON 导入、筛选、收藏筛选、软删恢复） | 是 |
| 简历与导出、模板预览 | `/resumes` 简历（编辑、6 套内置模板、浏览器预览、HTML/MD/JSON 导出、打印/另存为 PDF） | 是 |
| 投递 / 历史 / 提醒 | `/apply` 裁剪；`/tracker` 手工投递进度 + 状态历史 + 下一步 + 提醒；投递历史数据随备份保留 | 是（手工记录；自动投递不含） |
| 面试准备 / 记录 / 复盘 | `/interview` 题库历史、真实面试记录、复盘；AI 准备在 `/ai` 的 `interview_prep` | 是 |
| 搜索 / 设置 / 附件 / 数据集 | `/search` 本地搜索；`/settings` 数据集/备份/恢复点/存储/版本；`/materials` 附件上传下载删除 | 是 |
| AI 五类 | `/ai`：`jd_analysis`、`job_match`、`resume_generate`、`resume_polish`、`interview_prep`，API 直连 + 手动协作 | 是 |

## 6. 裁剪页面的数据去哪了

- 被裁剪页面只影响**入口与界面**。浏览器导入桌面全量包后，助手会话、邮件账户、投递/队列、知识库、事实台账、公司调研归档、模拟面试会话、外部简历、技能/MCP 等表原样存在于当前数据集的 SQLite 中；浏览器不读写，也不清理。
- 用浏览器“导出全量备份”再回桌面 2.6.6 导入，桌面版仍能看到这些数据。唯一被剥离的是凭据（模型 API Key、搜索/语音 Key、代理口令、邮箱授权凭据），邮箱账户恢复后需重新授权。
- 浏览器版对岗位、简历以外对象（投递记录、提醒、面试记录/复盘、题库、附件等）的删除是**显式确认后的真实删除**，不进桌面统一回收站；桌面版已存在的软删记录（`deleted_at` 非空）浏览器不会展示，也不会替用户恢复或清空。需要跨类型恢复时回桌面版。
- 从桌面版迁回浏览器时，如果旧数据里带着被裁剪页面的记录，浏览器不会因为“不认识”而拒绝导入——数据库校验只认 schema 与行数，不认页面是否实现；因此功能裁剪与数据兼容是两件事。

## 7. 测试与验证

### 7.1 分层

| 层 | 落点 | 覆盖 |
| --- | --- | --- |
| 领域纯函数 | `frontend/src/browser/domain/*.test.ts` | 资料条目解析、简历文档与 AI 文本脱敏、生成结果回填等 |
| 存储/备份/AI 内核 | `frontend/src/browser/core/**/*.test.ts` | 自动保存/回滚/配额、迁移与恢复点、ZIP 预检与导入矩阵、凭据剥离、全量往返、AI 配置/同意/prompt/解析/直连/历史、PWA/版本 metadata |
| 页面/组件 | `frontend/src/browser/features/**/*.test.tsx`、`ui/*.test.tsx` | 页面三态、CRUD、确认删除、跳转、错误文案、无障碍与窄屏 |
| 真实浏览器 E2E | `frontend/tests/browser/{smoke,profile-jobs,resumes-tracker-interview,materials-search-data,ai,pwa,cross-browser}.spec.ts`；配置 `frontend/playwright.browser.config.ts` | 5 项目矩阵；Chromium 跑全量扩展旅程，Firefox/WebKit/Android/iPhone 跑 smoke + cross-browser 数据旅程；最终 85 个用例 = 33 passed / 52 skipped / 0 failed；详见 §7.2 |
| 更新保护与兼容专项 | `runtime/browser-update-safety.mjs` → `runtime/browser-verification-20261228-2320/update-safety-report.json`；`runtime/browser-desktop-roundtrip.mjs` + `verify_desktop_roundtrip.py` → 同目录 `browser-roundtrip-report.json`、`desktop-roundtrip-verification.json` | 更新保护（脏数据阻止 → 保存后应用 → 数据保留 / 提示消失）；浏览器 → 桌面 2.6.6 真实往返（HTTP 200、4 岗位、16 资料条目、3 附件 SHA-256 一致、凭据剥离）；详见 §7.3 与 [数据迁移](browser-data-migration.md) |

### 7.2 真实浏览器矩阵与实测结果

- 项目：`chromium-desktop`、`firefox-desktop`、`webkit-desktop`（1440×900）；`android-chrome`（Pixel 7 仿真）、`iphone-safari`（iPhone 13 仿真，390×844 级移动视口）。配置用 `vite preview --mode browser` 在 `127.0.0.1:4174/ResumeForge/` 起真实构建产物；需先 `pnpm run build:browser`。
- 执行矩阵（实跑）：**5 个项目；Chromium 跑全量扩展旅程；Firefox/WebKit/Android/iPhone 跑 `smoke.spec.ts` + `cross-browser.spec.ts` 数据旅程**。扩展 journey spec 在非 Chromium 项目中通过 `test.skip` 跳过，`cross-browser.spec.ts` 在 Chromium 跳过；移动专用 smoke 用例仅在 Android/iPhone 运行。最终 **85 个用例 = 33 passed + 52 skipped + 0 failed**（日志 `runtime/browser-verification-20261228-2320/e2e-final2.log`；跳过均来自项目门控：Chromium 专属扩展旅程在其它项目跳过、移动专用 smoke 用例在桌面项目跳过）。
- 稳定性：首次全量 2 个 WebKit desktop smoke 因 onboarding 复选竞态失败（测试 helper 问题，不是产品功能失败）→ helper 改为 label 重试 + force check → 最终 85 个用例全绿（33 passed / 52 skipped）。
- 覆盖要点（用例名见 §3 各路由行）：
  - 冒烟：`/ResumeForge/` 启动、首次说明、manifest/版本 metadata/PWA 图标、无 `/api` 请求、无页面错误、无横向溢出；保留路由与裁剪说明页；`/favorites`、`/trash` 重定向；深链硬刷新与未知路径回首页；移动导航抽屉；Chromium 下 Service Worker 注册（scope `/ResumeForge/`）。
  - 资料 + 岗位：资料保存/照片/深链刷新保持；岗位新建、收藏、筛选、JSON 导入、软删、回收站恢复、AI 深链。
  - 简历 + 投递 + 面试：生成/结构化编辑/预览/导出/打印入口/软删/AI 润色链接；投递记录、状态历史、提醒与完成；准备集、面试记录、复盘 CRUD。
  - 附件 + 搜索 + 数据：上传/下载/搜索/删除；本地搜索、筛选深链、基本资料私密值隐藏；数据集、备份导出、new/replace 导入、恢复点、损坏/未来格式拒绝且不丢数据。
  - AI：手动模式深链/Prompt/解析失败恢复/合法解析/历史；直连模式记住密钥、同意、mock OpenAI 请求、401 失败、密钥删除（无需真实密钥）。
  - PWA：Service Worker 只缓存静态 shell（不含 `sw.js`、`/api/`、备份、`resume_forge.db`）；离线重载、离线编辑、恢复在线横幅消失；合成 `beforeinstallprompt` 驱动安装按钮；版本抽屉；完整关闭浏览器后用同一 profile 重开数据仍在。
  - 跨浏览器：资料/岗位/简历/投递/面试/附件/搜索/AI/设置/首页的真实数据旅程、重载持久化与各页无横向溢出（Firefox、WebKit、Android、iPhone 仿真）。
- 证据与截图：
  - 页面截图（最终交付）：`runtime/browser-verification-20261228-2320/screenshots-final/`（Chromium 1440×900、Firefox/WebKit 桌面与 Android/iPhone 视口仿真页面）；E2E 日志 `runtime/browser-verification-20261228-2320/e2e-final2.log`（85 个用例 = 33 passed / 52 skipped / 0 failed）。
  - 最终证据目录 `runtime/browser-verification-20261228-2320/`：`update-safety-report.json` + `update-01..03-*.png`、`browser-roundtrip-report.json` + `desktop-roundtrip-verification.json` + `roundtrip-01..04-*.png`、`browser-export-after-stage-a.zip`、`verify_desktop_roundtrip.py`。
- **已知边界（仿真不等于真机）**：Android/iPhone 仅为 **viewport 仿真**，不是真机结果；iOS/Android 实机未测。PWA 安装、浏览器存储回收、自动文件备份权限过期、各浏览器打印分页等真实设备/浏览器行为需人工验证；不把仿真写成真机结论。同步说明见 [browser-edition.md](browser-edition.md) 与 [browser-pages-deployment.md](browser-pages-deployment.md)。

### 7.3 最终实测证据（截至交付）

- **单元/组件**：
  - 存储/备份/迁移/凭据/格式/清单校验（22:20 最终复跑）：11 文件 103 项通过——`core/{errors,storage,database.persistence,migrations,importStore}.test.ts`、`core/backup/{archive.safety,credentials,roundtrip,formats,manifest.validation,assets.globals.validation}.test.ts`（含单包 format 1/7、collection 4/5/6/7、篡改与路径安全、凭据残留、替换恢复点、fail-closed 断言）；`core/{pwa,version}.test.ts` 另计 28 项通过。
  - AI（22:38 复跑）：8 文件 108 项通过——`core/ai/__tests__/{prompt,parsing,transport,service,history,run}.test.ts` + `features/ai/__tests__/{aiRepository,AiPage}.test.tsx`；tsc 0 errors。
  - PWA/版本脚本：`node --test scripts/build-browser-version.test.mjs scripts/build-browser-sw.test.mjs` 23 项通过；`features/pwa/{updateGuard,updateStatus,pwaUi}` 等 PWA Vitest 52 项通过。
  - 页面/仓库：profile 34、jobs 41、resumes 24、tracker 41、interview 49、materials 25、search 20 项（22:15 快照 234 项）；后续新增的 `MaterialsPage.test.tsx`、`searchSqlite.integration.test.ts`、`reminderRepository.test.ts`、`copyGuards.test.ts` 等也已落盘。
  - **全量单测**：首次全量运行 **10386 passed / 4 failed**——`inlineColorGuard` 1 个文件、`serverTime.guard` 1 项、`copyBudget` 2 项；均已修复并定向复跑通过；**最终全量单测（2026-12-29）**：`pnpm run test` → **1301 个测试文件全部通过；10390 passed / 1 skipped / 0 failed**（耗时 1619.11s；日志 `runtime/browser-verification-20261228-2320/unit-final2.log`）；`vitest run src/browser` → 51 files / 524 tests passed。**。早期本地运行出现过临时 probe 文件并发写入导致的模块解析噪声，以最终全量为准。
- **真实浏览器 E2E（实测）**：`frontend/playwright.browser.config.ts` + `frontend/tests/browser/{smoke,profile-jobs,resumes-tracker-interview,materials-search-data,ai,pwa,cross-browser}.spec.ts`；5 项目矩阵、执行范围与覆盖见 §7.2；最终 85 个用例 = 33 passed / 52 skipped / 0 failed（`e2e-final2.log`）。
- **PWA 更新保护（独立脚本实测）**：`runtime/browser-update-safety.mjs` → `runtime/browser-verification-20261228-2320/update-safety-report.json`：有脏数据时「立即更新」被阻止并显示“有未保存的修改，请先保存后再更新”，waiting worker 保留、页面不刷新不丢内容；保存后应用更新，重载后数据保留（“更新保护测试”）、更新提示消失（`bannerAfterUpdate=0`）；截图 `update-01-banner-dirty.png`、`update-02-blocked-dirty.png`、`update-03-after-update.png`。
- **浏览器 ↔ 桌面 2.6.6 往返（真实 Chromium + 后端隔离数据目录）**：`runtime/browser-desktop-roundtrip.mjs` → `browser-roundtrip-report.json`；`verify_desktop_roundtrip.py` → `desktop-roundtrip-verification.json`：浏览器导入 Stage A 桌面 format 7 collection（2 数据集、3 附件、99 个已填字段），切到导入的根数据集后新增岗位“浏览器新增岗位”，导出 `browser-export-after-stage-a.zip`（format 7、`type=dataset`、`api_key_included:false`、root job=4、13 个成员含 `user_files/` 3 项与两个随包数据集）；桌面 2.6.6 导入返回 **HTTP 200**，得到 4 个岗位（含浏览器新增）、16 条 `profile_entry`、3 个附件 SHA-256 全部一致、`mail_credential=0` 且邮箱账户为 `reauth_required`、LLM key 为空、合成密钥零残留（`residual_secret_leaks=[]`）。详见 [browser-data-migration.md](browser-data-migration.md)。
- **Stage A 原型证据**：`runtime/browser-stage-a-20261228-2120/`（`stage-a-v2-comparison.json`、`stage-a-desktop-import-report.json` 等），与上面的最终 UI/桌面往返证据相互独立。
- **已知边界（自动化未覆盖，需人工验证）**：
  - **Pages 已上线**：首次部署 run [52338184891](https://github.com/magicapple123/ResumeForge/actions/runs/52338184891) 成功（2026-12-29），公开地址 https://magicapple123.github.io/ResumeForge/，产品构建 `2.6.6-browser.20261228.67b32df8`；线上复核首页、`/jobs`/`/apply` 直接深链、SW/离线重载、岗位持久化与备份导出通过（证据 `pages-live/pages-live-report.json`）。真实回滚演练未执行。
  - 真实模型 provider 调用（CORS/鉴权/限流/计费/超时）；AI E2E 使用 mock OpenAI 与受控 401，不调用真实 Key。
  - iOS/Android **真机**、PWA 安装与存储回收策略、自动文件备份的真实权限过期、不同浏览器打印/另存为 PDF 的分页与字体差异。
- **代表性用例名**：
  - E2E：`boots under /ResumeForge/, accepts onboarding and serves the PWA manifest`、`renders every retained route and the trimmed-route explanation page`、`deep links survive a hard reload and unknown paths fall back to home`、`mobile navigation drawer and layout stay usable`（`smoke.spec.ts`）；`profile entries, photo and deep links persist across a reload`、`job create, favorite, filter, JSON import, soft delete, trash restore and AI deep link`（`profile-jobs.spec.ts`）；`resume generation, structured edit, preview, exports, print, soft delete and AI polish link`、`tracker records, status history, reminders and completion`、`interview prep, experience record and review CRUD`（`resumes-tracker-interview.spec.ts`）；`materials upload, download, search and deletion`、`global search finds local records, deep-links filters and hides private profile values`、`datasets, backup export, new/replace import, recovery point and rejection without data loss`（`materials-search-data.spec.ts`）；`manual workflow: deep link, prompt, parse failure recovery, valid parse and history`、`direct mode: remembered key, consent, mocked OpenAI request, 401 failure and key deletion`（`ai.spec.ts`）；`service worker precaches only static shell, works offline and keeps editing local data`、`data survives a full browser close and reopen with the same profile`（`pwa.spec.ts`）；`core data journey works and key pages fit in Firefox, WebKit and mobile viewports`（`cross-browser.spec.ts`）。
  - 备份/迁移：`builds a format 7 package with table counts, globals, extras and unknown fields`、`imports, re-exports and re-inspects without losing rows, assets, globals or unknown members`（`core/backup/roundtrip.test.ts`）；`keeps the existing workspace untouched when a hostile package is rejected mid-import`、`rejects case-insensitive member aliases`（`archive.safety.test.ts`）；`strips database and global credentials, marks mail accounts, and reports counts`（`credentials.test.ts`）；`migrates v1 to v2, sanitizes secrets, and writes a data-migration recovery point`（`migrations.test.ts`）；`rolls back memory on a quota failure of the dataset put and retries after recovery`（`database.persistence.test.ts`）。
  - 页面：`saves a new basic_info singleton (insert path) only after the user types`（`ProfilePage.test.tsx`）；`creates, edits, soft deletes and restores a job through the UI`（`JobsPage.test.tsx`）；`creates from the profile, edits the body, previews, prints, exports and opens AI polish`（`ResumesPage.test.tsx`）；`creates a track through the modal and refreshes the list`（`TrackerPage.test.tsx`）；`opens on prep, switches tabs, shows the empty state and links to AI prep`（`InterviewPage.test.tsx`）；`shows guidance and shortcut buttons for an empty keyword without querying`（`SearchPage.test.tsx`）。

## 8. 遗留事项与校准项（截至交付）

- **Pages 首次部署**：已完成（run [52338184891](https://github.com/magicapple123/ResumeForge/actions/runs/52338184891)，success；https://magicapple123.github.io/ResumeForge/），线上深链/404 外壳/SW/离线/备份导出验收通过；真实回滚演练未执行（仅保留方案）。已知 workflow 的 git tag 回退未过滤预发布（GH API 失败时可能取到预发布 tag），需留意。
- **最终全量单测**：首次全量发现并修复 4 个守卫失败（`inlineColorGuard`、`serverTime.guard`、`copyBudget`×2，定向复跑通过）；**最终全量单测（2026-12-29）**：`pnpm run test` → **1301 个测试文件全部通过；10390 passed / 1 skipped / 0 failed**（耗时 1619.11s；日志 `runtime/browser-verification-20261228-2320/unit-final2.log`）；`vitest run src/browser` → 51 files / 524 tests passed。
- **真实设备/真实 provider**：iOS/Android 真机、真实模型服务商（CORS/限流/计费/真实 Key）、自动文件备份权限过期、各浏览器打印分页需人工验证；文档明确区分 Playwright 仿真与真机，不把仿真写成真机结论。
- **截图目录**：最终页面截图在 `runtime/browser-verification-20261228-2320/screenshots-final/`（5 个项目，桌面 1440×900 与移动 390×844 视口仿真）；最终全量 E2E 日志为 `e2e-final2.log`（85 个用例 = 33 passed / 52 skipped / 0 failed）；线上 Pages 验收报告与截图在 `runtime/browser-verification-20261228-2320/pages-live/`。
- **文档登记与 1.x 文案**：`docs/doc-registry.json`/`docs/README.md`/CHANGELOG 已由本次提交更新并登记 6 篇浏览器文档；`browserCommon.error.backupUnsupportedSchema` 对 1.x 包的措辞风险仍建议后续确认。

