# 简历通轻量版（浏览器版）功能矩阵与裁剪清单

> 浏览器版现名 **简历通轻量版（ResumeForge Lite）**，严格只保留七个一级模块：首页 `/`、岗位广场 `/jobs`、简历中心 `/resumes`（含 `/resumes/edit`、`/resumes/preview` 制作台）、我的资料 `/profile`、模拟面试 `/interview`、AI 协作 `/ai`、设置 `/settings`。机器可读的桌面↔Lite 映射、桌面源码指纹与被移除路由理由登记在 `docs/browser-lite-parity.json`，由 `scripts/update_browser_lite_parity.py --check`、`backend/tests/test_browser_lite_sync.py` 与 Pages 工作流校验：桌面源码变更但未审核刷新指纹、缺少浏览器实现/测试、路由登记不一致都会失败。
>
> 相关文档：[架构与接口约定](browser-architecture.md) · [使用指南与数据风险](browser-edition.md) · [数据兼容与迁移](browser-data-migration.md) · [AI 协作](browser-ai.md) · [Pages 部署](browser-pages-deployment.md)

## 1. 口径

- 浏览器版是独立的静态构建（`VITE_BROWSER_MODE=1` → `frontend/dist-browser/`，base `/ResumeForge/`），部署在 GitHub Pages；没有后端进程、账号、云同步或服务端数据库。
- 业务数据是当前浏览器 IndexedDB 里的一份 SQLite 字节（与桌面 2.6.6 同构：revision `0042_job_queue_only`、epoch 2、备份格式最高 7）。页面不调用 `/api/*`；AI 直连由浏览器直接请求用户填写的模型地址。
- **单数据集**：只有一份「主数据」，没有多数据集管理或切换。桌面表里轻量版页面不读写的记录（邮件账户、助手会话、投递、事实台账等）在导入的库里原样保留，导出时原样带走；唯一会按安全规则改动的是凭据（见 [数据迁移 `4`](browser-data-migration.md)）。
- 被移除模块只影响入口与界面：旧链接与未知路径都落到 `OnlyDesktopPage`（「该功能已移至桌面完整版」+ 返回首页 + 下载桌面版），不再有逐模块「仅桌面版」占位页。

## 2. 七个模块

| 模块 | 路由 / 代码 | 保留能力 | 明确不做 / 与桌面的差异 | 测试落点 |
| --- | --- | --- | --- | --- |
| 首页 | `/`；`v3/pages/home/HomePage.tsx` | 问候与快捷操作；真实统计（简历总数、岗位总数、面试练习、资料完整度）；最近简历（继续编辑 / 预览）；最近岗位（详情）；面试练习（继续未完成、已暂停、查看报告、我的题库）；「数据安全」卡（仅保存在当前浏览器 + 备份数据入口）；桌面版推荐卡 | 没有示例数据，空态即真实空态；不做桌面首页的提醒月历、服务端待办/通知/助手面板、首次投递引导 | E2E `lite.spec.ts`（启动、七模块导航、移动抽屉）；无独立首页单测 |
| 岗位广场 | `/jobs`；`v3/pages/jobs/*`（`JobsView`、`JobDetailDrawer`、`JobFormModal`、`JobImportModal`、`CompareJobsModal`、`jobTextParse`、`liteOcr`）与 `v3/pages/ai/LiteJobBatchPanel`、`liteBatchRepo` | 岗位增删改查（硬删除，确认弹窗写明不可撤销）、收藏、标签、按招聘类型筛选、关键词搜索（标题/公司/城市/标签等）；多选与「AI 对比选岗」：批次、复用已有结论、强制重分析、取消与部分失败、历史批次；「识别招聘信息」：粘贴文本或上传/粘贴截图 → 本地 Tesseract OCR（中/英，按需加载）→ 校对表单或交给 AI 识别任务；详情内「需求解读」「匹配度分析」「据此岗位出题」「开始模拟面试」「用此岗位新建简历」；收藏筛选（页内按钮） | 不做链接抓取/自动采集、PDF/Word/TXT 招聘文件识别、多岗位批量识别、CSV 导入导出、投递队列、备注图片编辑、独立收藏页与回收站 | `v3/pages/jobs/jobTextParse.test.ts`、`v3/pages/ai/liteBatchRepo.test.ts`（对比批次）；E2E `lite.spec.ts`（AI 手动 Prompt 识别写入历史）、`rework-r04-r14.spec.ts`（岗位选择与窄屏） |
| 简历中心 | `/resumes`；`v3/pages/resumes/ResumesPage.tsx`、`resumeStore.ts` | 封面墙（真实分页文档缩略）；新建空白简历、从 6 套模板创建（经典/现代/精简/优雅/极简/学术）；编辑、复制、重命名、删除（不可撤销，连同其内部快照行）；按标题搜索、按模板筛选、按最近编辑或标题排序；预览（精确 PDF）与进入制作台 | 不支持外部简历导入、按 JD 或 AI 生成/改写、历史版本/命名版本/版本对比/回滚、回收站；没有 HTML/Markdown/JSON/PNG/Word 导出 | `lite/pdf/resumePdf.test.ts`（PDF 生成与字体）；E2E `lite.spec.ts`（保存后重载与真实可搜索 PDF 下载）、`rework-r04-r14.spec.ts` |
| 简历制作台 | `/resumes/edit`、`/resumes/preview`；`v3/pages/resumes/*` 与 `lite/pdf/*` | 三栏（窄屏折叠）：左栏仅「排版参数 / 本份简历结构 / 常用表达」。排版参数：模板与字体、主题配色（含重置）、字号与间距、页边距（含单项重置/整体重置）；本份简历结构：栏目顺序上移/下移、显示/隐藏、改名、删除栏目、添加自定义栏目；常用表达：新建、插入到选中栏目、删除。中栏：标题、条目、文本项与行内格式（加粗/斜体/下划线）、快速添加、多经历、删除条目、「从资料填充」；工具栏：撤销/重做、检查（完整性提示：空栏目、缺联系方式等）、保存到简历中心。右栏：A4 实时分页预览，缩放、阅读模式、专注预览、校验失败可重试。导出：预览 PDF / 下载 PDF（同一份真实 PDF，子集嵌入开源字体），系统打印；未保存草稿恢复、保存冲突（`SaveConflictError` → 另存为新简历或重新载入）、`Ctrl+S` 保存；行内格式保存为文本项可选 `runs`，未知字段原样保留 | 左栏不再有来源核对、历史版本/版本对比、大纲诊断等桌面面板；不提供 HTML/Markdown/JSON 导出入口（页内旧的转换函数已不接到导出菜单）；保存是显式操作，没有自动保存计时器（只有草稿兜底） | `lite/pdf/resumePdf.test.ts`；E2E `lite.spec.ts`（制作台保存后重载并下载真实可搜索 PDF） |
| 我的资料 | `/profile`；`v3/pages/profile/*`、`domain/profileEntries.ts` | 13 个内置分区手动录入：基本信息、教育经历、实习/工作经历、项目经历、专业技能、校园经历、荣誉奖项、个人总结/自我评价、学术成果、科研项目、知识产权、证书资质、语言能力；多条目增删改、按分区保存、未保存草稿、证件照上传/更换/移除（PNG/JPEG/WebP、≤2 MB，存为 data URL，桌面引用照片只提示无法预览）；分区深链 `?section=`；资料文本供制作台「从资料填充」与 AI 脱敏上下文 | **仅手动编辑**：不做 AI 整理/补全、PDF/Word 解析、图片 OCR、自定义分区编辑、方案管理、网申资料视图、照片裁剪（自定义数据原样保留但不提供编辑） | 旧版 `features/profile/{profileModel,repository,ProfilePage,ProfilePhotoField}.test.*` 仍覆盖仓储与模型（页面已由 v3 取代）；E2E `lite.spec.ts` 七模块与移动抽屉 |
| 模拟面试 | `/interview`；`v3/pages/interview/*` | **三个页签：模拟面试 / 题库 / 面试复盘**。模拟面试：面试设置（目标岗位、参考简历、题目来源=内置练习题/当前岗位题库/AI 手动或直连、面试类型 8 种、面试官风格 4 种、难度、轮数 **3–12 或「自动（8–12 轮）」**（题库题数不足 12 时只列出真实可完成的轮次）、补充重点）；文字多轮房间：逐轮问答、追问、计时、暂停/继续、提前结束、基础报告、AI 评分报告、重试本轮；每轮与 `paused`/`elapsed`/`rev` 持久化到会话，刷新或重开浏览器可恢复同一进度，离开/隐藏页面自动暂停并落盘计时，未提交作答草稿按会话/轮次/题目身份保存在 `localStorage`，未完成面试可在列表继续，历史记录可查。题库：按岗位/简历/临时材料生成（手动 Prompt 或直连、题目数量/题型/自定义要求、重复自动跳过）、追加到已有题库（保留已有题目 id、作答、批改与扩展字段）、手动增删题目与参考答案、写作答、AI 批改与得分、作答记录；**只按相同 `job_id` 关联岗位**，同名不同岗位不互认，岗位被删后按快照标题展示。面试复盘：新建/编辑/删除，可关联历史面试带入问题与报告，AI 辅助分析（手动/直连，新建与编辑走同一运行器）或纯手动，展示问题意图、回答不足、优化建议等 | 只有文字交互，**无语音识别/朗读/录音转写、无摄像头/视频、无实时语音通话**；无独立「面经」页与自动回写简历；做题与陪练都走统一 AI 任务与运行器 | `v3/pages/interview/{r03Rounds,r04r05Selection,r05BankRepo,liteRoomDraft,liteRoomState,liteReviewNew}.test.ts`、`LiteSessionRoom.pause.test.ts`、`LiteSessionTab.rounds.test.ts`；E2E `lite.spec.ts`（面试中途刷新恢复并生成真实报告）、`rework-r01-r03.spec.ts`（R06 未提交作答跨刷新保留、提交后清除）、`rework-r04-r14.spec.ts`（R04 同名岗位按 ID 区分、R13/R14 窄屏控件） |
| AI 协作 | `/ai`；`v3/pages/ai/*`、`core/ai/*` | 8 类任务：招聘信息识别、岗位需求解读、匹配度分析、岗位横向对比、生成题库、文字模拟面试、作答批改、面试复盘；手动 Prompt 与 API 直连双模式；发送前列服务商/地址/模型与资料范围并需同意；成功自动写入 AI 历史，失败/取消写元数据日志；历史按「全部/已完成/失败/已取消」筛选，已完成项可「查看结果」（直接展示已保存结果，并可展开回看保存的提示词与模型原文，**不重新请求**）或重新发起，失败/取消项可重试 | 不做简历生成/润色、AI 整理资料、自定义提示词工作台、求职助手、工具调用、联网搜索、流式输出、自动重试排队；**当前历史区没有单条删除/清空与「撤回同意」入口**（独立的历史删除面板与旧 AI 面板未接线）；历史随全量备份导出；详见 [browser-ai.md](browser-ai.md) | `core/ai/__tests__/*`、`v3/pages/ai/{liteBatchRepo,liteAiHistory}.test.ts`、`v3/pages/interview/liteReviewNew.test.ts`（新建复盘直连）；E2E `lite.spec.ts`（AI 中心手动 Prompt 识别、渲染结果并写入历史） |
| 设置 | `/settings`；`v3/pages/settings/{SettingsPage,AppearanceTab,StorageTab,LiteSections,LiteRestoreModal}.tsx` | 八个分区（见 §3）：外观与语言、AI 设置、数据管理、存储管理、备份提醒、应用管理、关于软件、桌面版推荐 | 没有数据集管理、自动备份、恢复点、历史备份列表、独立的版本与更新分区；不搬桌面 AI/搜索/代理/出网/语音/通知/更新安装等设置 | `core/{importOverwrite,importOverwrite.concurrency,backup/liteProvenance}.test.ts`；E2E `lite.spec.ts`（从设置导出全量备份）、`rework-r01-r03.spec.ts`（R01 另一标签页保存后拒绝覆盖；R02/R03 预览真实元数据、拒绝桌面备份、接受全新 Lite 备份） |

**外壳与全局**：七项导航（`v3/shell/nav.ts`）、首次说明（`StartModal`，确认时间写入 `onboardingAcknowledgedAt`）、页头版本徽标/保存状态/明暗切换/设置入口、离线横幅、更新提示（未保存/保存中/保存失败/面试进行中时阻止立即更新）、保存失败横幅与「重新加载已保存数据」、多标签页写代际检测（`storage.concurrentWrite`）。`StartModal`、`ShortcutsDrawer`、`ModelDrawer`、`InstallDrawer`、`DesktopDrawer`、`VersionSummaryModal` 都由 `V3Overlays` 管理。

## 3. 设置页（`/settings`）

| 分区（`?tab=`） | 真实内容 |
| --- | --- |
| `appearance` 外观与语言 | 外观：浅色 / 深色 / 跟随系统（`rf.theme`）；主题色：简历通蓝 / 松石绿 / 暮紫（`rf.accent`）；语言：简体中文 / English（`rf.locale`，整页重载生效） |
| `ai` AI 设置 | 当前模型（协议 · 模型名）与服务地址、密钥状态（已记住/尚未配置）、说明「模型配置会应用到岗位分析、题库生成、模拟面试和面试复盘」；「保存配置」打开模型配置弹层（服务类型、地址、模型、API Key、是否在本机记住）；「测试连接」发最小请求 |
| `data` 数据管理 | 顶部警示「数据仅保存在此浏览器。清理站点数据前请导出备份。」；导出备份（显示上次导出时间）；覆盖恢复 → 选择备份（打开 `LiteRestoreModal`）；迁移至桌面版 → 了解详情（打开版本说明）。旧深链 `?tab=backup`、「全量备份」、「本地存储」被归一到本分区（「版本与更新」归到 `about`，「外观与语言」归到 `appearance`） |
| `storage` 存储管理 | 估算已用/配额/百分比与估算时间；持久化存储状态（已获准/已被拒绝/尚未申请/不支持/读取失败）；「刷新估算」「申请持久化存储」；说明持久化仍无法防止手动清除 |
| `reminder` 备份提醒 | 提醒周期选择（每周/每两周/每月/关闭，写入浏览器偏好 `lite.backupReminder`）；上次导出时间与大小；提示文字与「立即备份」（真正导出并记录历史） |
| `app` 应用管理 | 安装应用（可安装时「安装到桌面」，否则「查看」安装说明）；「检查更新」；离线资源管理状态标签（已是最新/发现新版本等）与上次检查时间 |
| `about` 关于软件 / `desktop` 桌面版推荐 | 轻量版定位、参考桌面版版本与源码提交、简介、桌面版专属能力、下载桌面版、开源仓库、问题反馈 |

> 已知文案缺口（记录在案，未在本轮修复）：备份提醒的说明文字写「到期时会在首页提示备份」，但首页目前没有读取该周期并展示到期提醒的实现；关于软件卡里的「参考桌面版 v2.6.6 · 源码 e5765d7e」是写死在文案表里的参考提交，不随构建变化（版本说明弹层的构建信息是构建注入的真实值）。

## 4. 已移除的桌面路由

以下桌面路由在 Lite 中整体移除，不再有侧栏入口或独立说明页；直接访问会渲染 `OnlyDesktopPage`（「该功能已移至桌面完整版」+ 返回首页 + 下载桌面版）。理由登记在 `docs/browser-lite-parity.json` 的 `excludedDesktopRoutes`：

| 路由 | 处置 |
| --- | --- |
| `/apply` 投递台、`/webform` 网申填表、`/mail` 邮件 | 依赖桌面自动投递/表单引擎/邮箱同步与后端队列，整体移除 |
| `/tracker` 求职进度、`/analytics` 求职统计 | 不在七个模块内；投递与统计留在桌面版 |
| `/assistant` 求职助手、`/skills` 工作台、`/research` 公司调研 | 依赖 Agent 编排、工具/MCP 与联网抓取；轻量版由 `/ai` 的固定任务承担一部分 |
| `/knowledge` 知识库、`/claims` 事实台账、`/claims/drill` 事实核对 | 从轻量版移除 |
| `/materials` 资料箱、`/favorites` 独立收藏页、`/trash` 回收站 | 移除；收藏以岗位广场的「收藏」筛选保留，删除即永久删除，附件不单独管理 |
| `/resumes/external` 外部简历、`/search` 独立搜索页、其它未知路径 | 移除；岗位广场页内有搜索框，其余路径显示已移至桌面完整版的说明 |

**数据去哪了**：移除只影响入口与界面。导入的桌面库中投递记录、邮箱账户、助手会话、知识库、事实台账、资料箱附件等表原样留在 SQLite 中，浏览器不读写也不清理；导出后桌面版仍能看到。凭据在导出前剥离（邮箱账户恢复后需重新授权）。

## 5. 测试与验证入口

| 层 | 落点 | 覆盖 |
| --- | --- | --- |
| 数据内核 | `frontend/src/browser/core/**/*.test.ts` | 自动保存/回滚/配额、CAS 代际冲突、v1→v2 迁移与未来版本拒绝、ZIP 预检安全、清单/资产/凭据校验、Lite 来源标记（`liteProvenance.test.ts`）、覆盖恢复与并发中止（`importOverwrite*.test.ts`）、format 1–7 矩阵、导出→导入往返、AI 配置/同意/Prompt/解析/传输/历史、PWA/版本 |
| 领域纯函数 | `frontend/src/browser/domain/*`（被页面测试覆盖） | 资料条目解析、简历文档与 AI 文本脱敏 |
| Lite 页面与仓储 | `frontend/src/browser/v3/pages/**/*.test.ts*`、`lite/pdf/{resumePdf,resumePdfMatrix,resumePdfStyle}.test.ts` | 岗位文本解析、AI 批次复用与历史回看、面试轮次/暂停持久化/选择、题库按 ID 关联、房间草稿与状态、复盘新建直连、制作台撤销栈与模型、PDF 四种字体与分页矩阵 |
| 历史遗留代码 | `frontend/src/browser/features/**`、`ui/browserNavigation.test.ts` 等 | 旧版功能页面与旧导航的单元测试仍在仓库里；它们**不在路由中**，不能当作 Lite 的当前功能依据 |
| 真实浏览器 E2E | `frontend/tests/browser/{lite,rework-r01-r03,rework-r04-r14}.spec.ts`、`helpers.ts`；配置 `frontend/playwright.browser.config.ts` | 对 `dist-browser/` 构建产物运行；旧版 10 个 spec 归档在 `frontend/tests/browser-legacy/` 仅作历史参考 |
| 同步守卫与部署 | `scripts/update_browser_lite_parity.py --check`、`backend/tests/test_browser_lite_sync.py`、`.github/workflows/pages.yml`、`frontend/scripts/browser-pages-smoke.mjs` | 桌面指纹/实现/测试/路由登记一致性；Pages 部署前 Chromium 业务冒烟 |

具体用例数、通过数与线上验收记录以当轮交付报告为准，本文不写死；移动端仅 viewport 仿真，真机与真实模型 provider 属人工验证边界。

## 6. 维护

- 调整 Lite 路由、导航或增删能力：同步 `v3/shell/nav.ts`、`BrowserApp.tsx`、`docs/browser-lite-parity.json`（审核后 `python scripts/update_browser_lite_parity.py --write`）与本文、[browser-edition.md](browser-edition.md)、[browser-architecture.md](browser-architecture.md)。
- 桌面侧改动被 `browser-lite-parity.json` 指纹覆盖的源码：先判断 Lite 是否受影响，再决定更新实现并刷新指纹，不能直接 `--write` 绕过。
- 新增/删除浏览器数据能力：同步 [browser-data-migration.md](browser-data-migration.md) 与 [browser-ai.md](browser-ai.md)（涉及 AI 时）。
