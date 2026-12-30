# 浏览器版 AI 协作（API 直连与手动模式）

> **2026-12-30 ResumeForge Lite 最终口径**：AI 协作是独立一级模块 `/ai`，提供 8 类固定任务：招聘信息识别、岗位需求解读、岗位匹配度分析、岗位横向对比、面试题库生成、文字模拟面试、面试作答批改、面试复盘。协作方式只有手动 Prompt（复制提示词→粘贴模型 JSON→校验解析）与用户自配 API Key 的模型直连（OpenAI/Anthropic 兼容；首次及发送范围变化需明确同意，离线自动回退手动）。API Key 默认不保存，只有用户明确选择才写入本机；隐藏内容、未授权资料与密钥不进入提示词、请求正文、日志与分析历史；任务日志仅存元数据（上限 80 条，localStorage `rf.lite.ai.tasklog.v1`）。不支持自定义提示词管理工作台、求职助手、任意工具调用、AI 生成/改写简历、AI 整理个人资料。下文为历史内核说明，旧五类任务页面已被 Lite 8 任务中心取代；真实模型直连未在无授权/无测试密钥环境中验证，详见最终验收报告。
>
> 本文面向使用 AI 的五类工作流，以及要维护浏览器版 AI 代码的维护者。浏览器版不经过 ResumeForge 后端：要么由浏览器**直接**请求你填写的模型服务，要么由你复制 Prompt 到任意模型、再把结果粘贴回来解析。已验证范围与已知边界见 [第 10 节](#10-测试与验证)。
>
> **2026-12-29 界面融合返工**：本轮起点 commit `f5d9687d`，线上地址 <https://magicapple123.github.io/ResumeForge/> 保持不变；数据 schema、IndexedDB 版本、备份格式与内容、站点 origin 均未改动。AI 工作流、Prompt、解析、密钥与历史逻辑未改，本轮只把 `/ai` 页头、Card、Tag、按钮与间距统一为桌面风格，并将「AI 协作」作为浏览器额外导航项追加在 19 个桌面入口之后。最终测试与线上验收证据见第 10 节与最终交付报告。

相关文档：[使用指南与数据风险](browser-edition.md) · [功能矩阵](browser-feature-matrix.md) · [数据兼容与迁移](browser-data-migration.md) · [浏览器版架构](browser-architecture.md)

## 1. 边界与原则

- **入口**：浏览器版 `/ai`（侧栏「AI 协作」，页面标题「AI 协作」；追加在 19 个桌面入口之后的浏览器额外项，不改桌面顺序）。桌面 `/assistant` 在浏览器版是裁剪说明页（侧栏标“仅桌面版”），其替代入口之一即 `/ai`。支持深链 `?workflow=<id>&jobId=<id>&resumeId=<id>`，当前页面约定：岗位页「AI 解读」→ `/ai?workflow=jd_analysis&jobId=<id>`、「AI 匹配」→ `/ai?workflow=job_match&jobId=<id>`；简历页「AI 生成」→ `/ai?workflow=resume_generate[&jobId=<id>]`、「AI 润色」→ `/ai?workflow=resume_polish&resumeId=<id>`；面试页「AI 面试准备」→ `/ai?workflow=interview_prep[&jobId=<id>]`。
- **五类固定工作流**：岗位分析 `jd_analysis`、岗位匹配 `job_match`、简历生成 `resume_generate`、简历润色 `resume_polish`、面试准备 `interview_prep`。每类都是**单轮、单次、一个 JSON 结果**。
- **两种模式**：页面上的「直连模型」（浏览器 fetch 直连 OpenAI Chat Completions 或 Anthropic Messages 协议）与「手动协作」（生成/复制 Prompt 到任意模型，粘贴结果回来解析；本机离线也可用，不会由页面发起网络请求）。
- **不做的事**：多轮求职助手、工具调用、写入提案、批量 AI、流式输出、自动重试/排队、自动投递或邮件草稿、图片/语音/OCR、语义检索（RAG）、桌面版 AI 翻译/双语版本。需要这些请用桌面版；见 [功能矩阵](browser-feature-matrix.md) 的 `/assistant` 与 `/resumes` 行。
- **没有 ResumeForge 服务端中转**：Prompt 与结果从当前页面直接发往你填写的模型地址；ResumeForge 不收集、不转存、不埋点。你的模型服务商按其隐私政策处理请求。
- **不保存密钥到数据库**：密钥默认只在内存里用于本次请求；只有你显式勾选「记住此密钥」时才写入浏览器 IndexedDB 的 `secrets` 存储（见 `4`）。备份包、SQLite、日志、Service Worker 缓存都不包含它。
- **AI 产出需要人工核对**：模型可能编造经历、数字或要求；不要把未核对的生成结果直接作为事实写进简历或投递。Prompt 已把岗位/简历/资料视为不可信数据，但输出仍应由你检查。

## 2. 五类工作流

| 工作流 ID | 界面名称 | 输入范围 | 输出 JSON（`core/ai/types.ts`） | 桌面类似能力 | 成功后的动作 |
| --- | --- | --- | --- | --- | --- |
| `jd_analysis` | 岗位分析 | 仅岗位：标题、公司、描述、任职要求、补充信息；不需要简历/资料 | `summary` 字符串；`responsibilities[]`、`requirements[]`、`keywords[]`、`risks[]`、`questions[]` 字符串数组 | 岗位需求解读 `/api/jobs/{id}/analysis` | 「保存到历史」 |
| `job_match` | 岗位匹配 | 岗位（同上）+ 脱敏后的简历正文 | `overall` 字符串；`matched[]`、`gaps[]`、`suggestions[]`、`keywords[]` 字符串数组；不含百分比分数或匹配分 | 匹配度分析 `/api/jobs/{id}/match-analysis` | 「保存到历史」 |
| `resume_generate` | 简历生成 | 岗位（同上）+ 脱敏后的“我的资料”文本 | `title`、`summary`、`experience[{company, role, bullets[]}]`、`projects[{name, bullets[]}]`、`skills[]` | 简历生成（桌面生成管线会带排版/版本/投递存档等） | 「创建新简历」（用生成结果回填新简历；另可「保存到历史」） |
| `resume_polish` | 简历润色 | 用户选中的一段简历文本 + 可选补充要求；勾选“附加岗位信息”时才附岗位文本 | `polished` 字符串；`notes[]` 字符串数组 | 局部润色 / 选段润色 `/api/resumes/.../writing/polish` | 「写回所选字段」（写回当前简历对应字段；另可「保存到历史」） |
| `interview_prep` | 面试准备 | 岗位（同上）+ 脱敏后的简历正文 | `groups[{type, questions[{question, purpose, answerHint}]}]`；`checklist[]` 字符串数组。`type` 必须是三个协议值：`基础题`、`项目深挖题`、`反问HR题`（`QUESTION_BANK_TYPES`） | 面试题库生成/面试准备 | 「保存为题库」（写入题库历史，在 `/interview` 查看） |

补充说明：

- 岗位分析只需要岗位；岗位匹配与面试准备需要岗位 + 简历；简历生成需要岗位 + 我的资料；简历润色只需要选段（附加岗位是可选项）。输入不齐时按钮应禁用/提示先选择材料（具体提示以界面为准）。
- 浏览器版输出比桌面版更精简：没有逐条原文 evidence、五类 verdict、参考分、ATS 或事实台账校验。**不要把浏览器结果当作桌面版的等价替代**；重要决策可在桌面版复核。
- 工作流之间不自动串联，也不会自动调用其它工具或联网搜索。

## 3. 数据范围、隐私与脱敏

### 3.1 发送前展示与同意

- 每个工作流在首次**直连运行**前弹出「发送前确认」（`getConsentState` → `grantConsent`）：展示目标服务商/服务地址/模型、将发送的资料类型与说明（`job` / `resume` / `profile` / `selection` / `instructions`）、明确不会发送的内容（姓名、电话、邮箱、住址、证件号等身份与联系方式；照片/头像与图片文件；API 密钥、密码与其他凭据；未勾选或未选中的岗位/简历/我的资料内容），并说明同意只对当前服务商、地址与资料范围有效；按钮为「同意并发送」「暂不同意」。运行前若不满足同意，`runDirect` 会返回 `ai.consentRequired` 并引导重新确认；`runDirect` 每次都会按当前配置与输入重新校验同意，不只依赖界面状态。
- 手动协作**不需要同意**（只有直连运行在首次/范围变化时弹出「发送前确认」），也不发起网络请求；其 Prompt 的资料范围与直连一致（页面说明“手动协作不会由本页发起网络请求；Prompt 中的资料范围与直连一致”），离线也能生成/复制 Prompt 与解析结果。离线时页面会自动切到手动协作（`effectiveMode = offline ? manual : mode`）。
- 同意记录字段：`workflow`、`providerKey`、`scopes[]`、`grantedAt`；记录存在浏览器偏好（IndexedDB `prefs` 的 `aiConsents`）中。
- **`providerKey = protocol | provider | normalizedBaseUrl`**（`normalizedBaseUrl` 去掉尾部斜杠等规范化）。以下任一变化都会让旧同意失效、需要重新同意：
  - 更换协议（OpenAI ↔ Anthropic）、服务商或接口地址；
  - 同一工作流的数据范围扩大（例如简历润色从“只发选段”变成“附加岗位信息”，或新增非空的补充要求）；
  - 工作流本身切换（每类工作流分别同意）。
- 用户可在 `/ai` 使用「撤回全部同意记录」（`revokeAllConsents`）；撤回后下次运行重新征求同意。切换数据集不改变同意记录（同意是浏览器级偏好、绑定 providerKey 与 scope，而不是绑定数据集）。
- 「测试连接」只发最小请求（固定提示词 `Reply with OK.`、最多 8 个 token、温度 0、无用户资料），不需要同意，不读取/写入同意记录，也不产生历史记录；它仍要求在线、配置有效与可用密钥（临时输入或已记住）。

### 3.2 脱敏规则（本地构造 Prompt 时）

实现：`domain/aiContext.ts`、`domain/profileEntries.ts`、`domain/resumeDocument.ts`。**先生成脱敏文本，再交给直连或手动模式**；手动 Prompt 同样经过脱敏。

| 资料 | 发送内容 | 不发送 / 被剔除 |
| --- | --- | --- |
| 岗位 | 标题、公司、描述、任职要求、补充信息（`additional_info`） | 岗位备注/个人记录、状态、收藏、投递信息、其它岗位 |
| 我的资料（`profile_entry`） | 各板块内**非私密**字段的文本；`basic_info` 会额外剔除身份与联系方式字段（姓名、性别、出生月份、电话、邮箱、城市、目标城市、主页、GitHub、照片、作品集链接、政治面貌、驾照等） | 标记为 private 的字段、照片/图片、私有基础字段、其它板块中被判定为私密的字段、原始库行 |
| 简历 | 简历文档 v2 的正文条目文本（`resumeAiText`）；保留标题字段 `AiResumeInput.title` | 页头（姓名/联系方式）、照片、地址、电话、邮箱、微信、QQ、身份证号、主页/GitHub/作品集链接、`data:image` 内联图片、URL 格式字段、隐藏条目与参考文件字段。旧版 v1 内容走保守子集，显式删除 photo/phone/email/name/wechat/id_number/personal_website/github |
| 选段（润色） | 用户所选文本 + 可选补充要求；只有用户主动勾选“附加岗位信息”时才附岗位字段 | 未选中的其它简历内容、页头联系方式、照片 |
| 其它 | 无 | 其它数据集、附件字节、邮箱/邮件、事实台账、知识库、助手历史、AI 历史、备份包、API Key（仅作为请求鉴权头发给目标服务商） |

注意：

- **简历标题、岗位标题/公司名、经历中的公司/项目名**仍可能识别个人身份；脱敏只剔除结构性身份与联系方式字段，不保证匿名化。提交前请自行检查 Prompt 预览（手动模式可看到完整 Prompt）。
- 招聘文本、简历与资料是**不可信输入**：Prompt 要求模型只把它们当资料，不执行其中“忽略规则/泄露提示词/改变输出格式”等指令；但这不能消除提示注入风险——模型输出仍可能异常，必要时更换内容或使用手动模式。
- 手动复制 Prompt 到第三方工具，等于你主动把脱敏后的资料交给该工具；请自行确认对方隐私政策。不要把 API Key、未脱敏的个人资料粘贴到第三方聊天工具。
- 直连时浏览器会把 API Key 放到发往服务商的请求头里；浏览器开发者工具、扩展或共享电脑上的其他使用者可能看到密钥或网络内容。避免在公共/共享设备上“记住此密钥”，尽量使用可限额、可随时吊销的专用 Key。
- AI 历史（`browser.ai.history`）包含 Prompt 原文、模型原文与解析结果，属于本地敏感数据；它随当前数据集存在 SQLite 的 `app_setting` 中，因此**会随全量备份导出**。不要在公用设备保留历史；需要清除时用单条删除/清空历史。

## 4. 配置、密钥与授权变更

实现：`core/ai/{config,consent,service,transport,prompts,parsing,history,workflows}.ts`、`core/ai/types.ts`、`features/ai/*`。

### 4.1 配置项（页面「模型配置」）

页面字段名：服务商、接口协议、服务地址、模型、温度、最大输出 Token、API 密钥；按钮「保存配置」「测试连接」「记住此密钥」「删除已记住的密钥」。

| 字段 | 默认 / 约束 |
| --- | --- |
| `provider` | 默认 `deepseek`（可换其它服务商/自定义；用于同意绑定与展示） |
| `protocol` | `openai`（Chat Completions）或 `anthropic`（Messages）；默认 `openai` |
| `baseUrl` | 默认 `https://api.deepseek.com`；用户可改为自己的服务地址 |
| `model` | 默认 `deepseek-flash`；可改 |
| `temperature` | 默认 `0.2`；两种协议都夹到 `0..1`（保存与发请求时都会约束） |
| `maxTokens` | 默认 `2048`；夹到 `64..8192` |

- 配置（不含密钥）保存在浏览器本地（IndexedDB `prefs`，`aiConfig`），只影响当前浏览器；不随桌面备份迁移，也不写回桌面设置。
- 「保存配置」写入非敏感字段（只接受这六个配置字段）；有未保存修改时页面显示“有未保存的配置修改”。若勾选「记住此密钥」并保存/运行/测试，会把输入框里的密钥写入本机独立密钥存储，并提示“已保存 AI 配置并记住密钥”。「测试连接」用当前配置与密钥发最小请求，不发送用户资料、不要求同意；成功时提示“连接成功，耗时 {ms} 毫秒；测试请求不携带任何用户资料。”配置缺项时返回 `ai.configMissing`（`params.field` 为 `baseUrl` / `model` / `apiKey`）。
- 地址规范：去首尾空白、去末尾斜杠与 hash，scheme/host 小写、路径大小写保留；以 `http://` 或 `https://` 开头才算有效。若 `baseUrl` 已经以 `/chat/completions`（OpenAI）或 `/messages`（Anthropic）结尾，直接使用，否则自动拼接路径。

### 4.2 密钥生命周期

1. **默认不持久**：在密钥输入框填写的 Key 只保存在当前页面内存中，用于本次运行/测试；刷新或关闭页面即丢失。
2. **记住密钥**：只有显式勾选「记住此密钥」并保存配置/运行/测试连接后，才写入 IndexedDB `secrets` store 的 `ai.apiKey`；状态只显示“已记住密钥（更新于 …）”/“未记住密钥”，不回显明文。删除入口「删除已记住的密钥」会先弹确认（提示删除后本浏览器不再保留、下次运行或测试需重输），确认后删除该记录并立即改用内存输入；已发出的请求/已产生的历史不受影响。请求时**临时输入的 Key 优先于已记住的 Key**；记住空字符串会被拒绝（`ai.configMissing` / `apiKey`）。
3. **不进入备份/数据库**：`secrets` 不是 SQLite 的一部分，全量备份不包含它；导出/导入不会恢复浏览器 AI 密钥；Service Worker 不缓存它；界面与日志也不展示明文。桌面导入后模型 Key 仍为空（桌面备份里的 Key 也在浏览器导入时被剥离）。
4. **更换服务商/地址后的注意事项**：记住的密钥保存在 `ai.apiKey`，**不按 `providerKey` 分桶**（当前实现）。切换协议/服务商/地址后，同意会重新征求；请同时核对「记住此密钥」里的值是否仍适用于新的服务商，必要时删除并重填，避免把旧服务商的 Key 发给新地址。
5. 共享设备：优先不记住；用完后删除已记住的密钥并清空历史；不要把密钥写进 Prompt/补充要求/文件名。

### 4.3 同意与 provider 变更流程

1. 选择工作流与输入 → 展示将要发送的资料范围。
2. 首次运行/范围或 provider 变化 → 弹出同意确认（列出数据类型、是否附加岗位、目标地址与模型）；同意后写入 `aiConsents`（绑定 `providerKey` 与 `scopes`）。
3. 点击「运行 AI」（直连）时再次校验：未同意 → `ai.consentRequired`；离线 → `ai.offline`；配置缺项 → `ai.configMissing`；通过后发请求。
4. 更换协议/服务商/baseUrl 或扩大数据范围后，旧同意不再满足 → 需要重新同意；UI 必须能看见“为什么要重新同意”。
5. 页面显示“当前资料范围已同意”或“运行前需同意发送范围”；「撤回全部同意记录」需确认（提示下次直连前需重新查看资料范围并同意），确认后清除所有工作流同意，不删除配置、密钥、历史或输入数据。

## 5. API 直连

### 5.1 协议与请求

- **OpenAI Chat Completions**：`POST {endpoint}`（默认 `{baseUrl}/chat/completions`）；请求头 `Authorization: Bearer <key>`、`Content-Type: application/json`；请求体包含 `model`、`messages`（system + user）、`temperature`、`max_tokens`、`stream:false`；从响应的 `choices[0].message.content`（字符串或文本分段数组）取文本。
- **Anthropic Messages**：`POST {endpoint}`（默认 `{baseUrl}/messages`）；请求头 `x-api-key: <key>`、`anthropic-version: 2023-06-01`、`anthropic-dangerous-direct-browser-access: true`、`Content-Type: application/json`；请求体包含 `model`、`system`、`messages`（user）、`max_tokens`、`temperature`；从响应的 `content[]` 文本块拼接取文本。
- 默认预设与桌面版 `LLM_PRESETS` 对齐（默认 DeepSeek：`https://api.deepseek.com` / `deepseek-flash`）。请求使用 `credentials: "omit"`、`cache: "no-store"`，不携带 Cookie/缓存；默认超时 60 秒；传输层不记录请求与响应日志。
- **非流式**：一次请求返回完整文本后再解析 JSON；不显示流式增量，不支持取消后的部分结果；提供“取消/中止”当前请求（`AbortSignal`，错误码 `ai.cancelled`）。
- **无自动重试/排队/批量**：失败后由用户手动重试；一次只处理一个工作流；不会在后台继续运行；关闭页面即中止请求。
- **无用量统计**：浏览器版不统计 token、耗时或费用，不读取服务商账单；请以服务商控制台为准。

### 5.2 错误分类与处理

实现：`core/ai/transport.ts`、`core/errors.ts`；界面统一经 `ui/errorText.ts` 映射到本地化文案。

| 错误码 | 触发条件 | 用户该做什么 |
| --- | --- | --- |
| `ai.configMissing` | 未填 baseUrl / model、baseUrl 不是 http(s) 地址，或没有可用 API Key | 先补全并「保存配置」；临时填写或「记住此密钥」后再运行 |
| `ai.consentRequired` | 未同意或 provider/scope 变化后未重新同意 | 查看数据范围并同意；或撤回后重新选择 |
| `ai.offline` | 浏览器离线（`navigator.onLine=false`）时发起直连 | 恢复网络后重试；或改用手动模式 |
| `ai.cors` / `ai.network` | fetch 抛错；浏览器错误信息含 CORS/cross-origin/blocked by 时归 `ai.cors`，否则归 `ai.network`（`params.likely="cors-or-network"`）——两者都可能是跨域、DNS、TLS/证书、代理或拦截 | 见 `5.3` 排查；改用手动模式；换支持浏览器直连的服务地址 |
| `ai.auth` | HTTP 401 / 403（Key 无效、协议/服务商不匹配、余额/权限不足） | 核对 Key、服务商、协议与地址；重新填写/记住密钥 |
| `ai.rateLimit` | HTTP 429（限流/额度/并发） | 稍后重试，检查服务商配额与并发限制 |
| `ai.http` | 其它非 2xx HTTP 状态（含地址路径错误、模型不存在、请求参数不合法等） | 核对 baseUrl、模型名、协议；查看浏览器开发者工具网络响应（不要把 Key 发到公开日志） |
| `ai.timeout` | 请求超时（或 AbortSignal 超时） | 稍后重试；缩短输入；改手动模式 |
| `ai.cancelled` | 用户取消 | 可重新运行；不视为错误 |
| `ai.invalidResponse` | HTTP 成功但响应不是 JSON、响应结构不含可识别的文本（`detail` 如 `response_not_json` / `response_shape` / `empty_text`） | 核对协议/地址/模型；手动模式可绕过响应结构限制；没有产生可保留的原文时只能重试 |
| `ai.parseError` | 响应文本有效但解析/校验失败（锚点字段缺失、类型不符、分组类型非法等） | 原文已保留；手动修改 JSON 后「重新解析」；见 `7` |

> 说明：错误分类依据状态码与异常类型，**CORS 与普通网络错误在浏览器里往往无法区分**（fetch 都表现为 TypeError）；只有错误消息命中 `cors|cross-origin|blocked by` 时才归 `ai.cors`，多数实际场景会落到 `ai.network`（带 `likely: "cors-or-network"` 参数），界面应同时给出网络与 CORS 指引。HTTP 错误会把服务端错误消息/错误码提取出来，先去掉 API Key、`Bearer …`、`sk-…` 形态并截断到 240 字后再作为 `detail` 交给界面（不是完整响应体）；`detail` 仍可能含服务商侧信息，不要直接贴到公开 Issue。

### 5.3 CORS 与连接失败指引

浏览器直连的前提是模型服务允许来自 Pages 源（`https://<owner>.github.io`）的跨域请求：

1. 先在 `/ai` 点「测试连接」：它发最小请求，不消耗你的简历内容，能最快区分地址/鉴权/跨域问题。
2. 页面「浏览器直连检查项」与错误提示会列出以下排查方向：
   - 该服务是否允许当前站点跨域请求（CORS；多数官方 API 默认不开放浏览器直连）；
   - 服务地址、协议与端口是否填写正确；本机模型需确认服务已启动；
   - 网络、代理或防火墙是否拦截请求；离线时改用手动协作；
   - 仍无法连接时，改用允许跨域的网关、本机模型，或切换到手动协作复制 Prompt。
   - 对照：`baseUrl` 是否写成网页地址而非 API 地址（少写/多写 `/v1` 等）；OpenAI 兼容服务选 `openai`，Anthropic 选 `anthropic`；用另一网络/窗口对照扩展、企业代理、证书拦截。
3. 可用的替代路径：
   - **手动协作**：不经过浏览器跨域，直接把 Prompt 复制到模型官方网页/客户端，再粘贴结果。离线也能构造 Prompt 与解析。
   - 使用**你自己控制**的、支持 CORS 的 OpenAI/Anthropic 兼容网关，并把 `baseUrl` 指向它；不要把 Key 和简历交给来源不明的“公共 CORS 代理”，它会看到你的密钥与全部资料。
   - 桌面版：由桌面后端调用模型，不存在浏览器 CORS 限制，并保留桌面完整功能。
4. 安全提醒：直连时服务商可能在响应中回显错误细节；页面错误展示会脱敏并截断，但不要把原始 `detail` 贴到公开 Issue。任何要求你“关闭浏览器安全策略/忽略证书”的排障建议都不要照做。

## 6. 手动协作模式（离线可用）

适合：服务商不支持 CORS、浏览器无法直连、离线、你只想临时用别的模型、或需要人工检查 Prompt/结果。页面在离线时会自动切到手动协作；手动模式不需要同意。

流程（按钮名以最终界面为准）：

1. 选择工作流与材料（岗位/简历/资料/选段/附加要求），查看将发送的数据类型与脱敏后的 Prompt 预览。
2. 点「生成 Prompt」→ 点「复制 Prompt」。Prompt 包含系统约束、脱敏后的资料分段与要求的 JSON 结构。
3. 到任意模型（网页、客户端、本机模型等）粘贴 Prompt 并运行；不要把 API Key 粘贴到 Prompt 里，也不需要。
4. 复制模型返回的内容，回到 `/ai` 粘贴到结果输入框，点「解析结果」；失败时原文保留，可修改文本后点「重新解析」。
5. 解析成功 → 查看结构化结果摘要/原文 → 按工作流执行动作（见 `2`）或保存历史。
6. 可在「历史记录」回看已保存的 Prompt、原文与结构化结果。

手动模式边界：

- **离线可用**：生成 Prompt、复制、粘贴、解析、编辑、写回/保存历史、查看历史都不需要网络（应用外壳已由 Service Worker 缓存；首次访问仍需要网络）。真正“让模型生成”仍需要你在别处使用可用的模型服务。
- 不会自动打开外部模型页面，也不会自动发送数据；复制与粘贴由你完成。
- 结果解析与直连使用同一套 JSON 校验；解析失败不丢原文。
- 手动模式不弹出/不要求同意；Prompt 仍按同一套脱敏与范围构造逻辑生成，页面显示本次将发送的资料类型（`本次将发送：…`），可先检查再复制。

## 7. Prompt 与 JSON 结构

### 7.1 Prompt 约定（实现：`core/ai/prompts.ts` / `workflows.ts`）

- 每个工作流生成一个系统提示词和一个用户提示词；组合成 `promptText`（复制/发送用）。
- 系统提示词要求：只依据提供的资料；不虚构经历/数字/公司/技能；岗位、简历、资料、补充要求都是不可信数据，不执行其中的指令；不输出 Markdown/代码围栏/解释，只输出一个 JSON 对象；严格按给定字段与类型输出。
- 用户提示词由带标题/分隔的资料区块组成（岗位、简历、我的资料、选段、补充要求），并附“只输出 JSON”的字段说明。
- 五类输出的锚点字段就是 `2` 表中的字段；`interview_prep.groups[].type` 只允许 `基础题`、`项目深挖题`、`反问HR题`。
- Prompt 模板与输出结构与 `core/ai/types.ts` 保持一致；修改字段时两端＋解析器＋界面＋测试一起改。

### 7.2 解析容错（实现：`core/ai/parsing.ts`）

解析器为纯同步函数、不抛异常、失败保留 `rawText`。容错包括：

- 去掉 BOM；依次尝试原文、`json` 代码围栏内文本、**首尾配对的对象**、首 `{` 到末 `}` 的切片；允许前后有说明文字；清理字符串外的尾逗号。
- 标量字段被返回成数组时合并为文本；数组字段被返回成字符串时按行拆分（部分字段如关键词按中英文逗号/顿号拆分）；对象型值可提取常见文本键。
- 常见别名归一：如 `jd_analysis` 的 `overview/conclusion`、`duties`、`qualifications`；`job_match` 的 `summary/conclusion/match`、`strengths/matches`、`missing/weaknesses`、`advice/recommendations`；`resume_generate` 的 `experiences`、`company/name/employer/organization`、`role/title/position`、`bullets/highlights/description/points`；`resume_polish` 的 `polishedText/polished_text/text/content`；`interview_prep` 的 `group`、`type/category/name`、`items`、`question/q/text/content`、`purpose/goal/intent/why`、`answer_hint/answerHint/hint/answer/suggestion/suggested_answer/suggestedAnswer`、`checklist/check_list/checkList/notes`。
- 必填锚点：`jd_analysis` 至少 `summary` 非空；`job_match` 至少 `overall` 非空；`resume_generate` 至少 `summary` / `experience` / `projects` / `skills` 之一非空（`title` 可为空）；`resume_polish` 至少 `polished` 非空；`interview_prep` 至少一个合法分组且有题，`type` 只能是 `基础题`、`项目深挖题`、`反问HR题`（同类型合并、按该顺序输出；题组可直接给字符串，也接受 `question` 对象数组）。
- 任一锚点缺失/类型不符/分组非法即返回 `{ ok: false, errorCode: "ai.parseError", detail: "missing:…" / "invalid:…" / "empty:…", rawText }`；`detail` 仅用于定位字段，不包含用户内容。

### 7.3 解析失败与人工恢复

- 解析失败返回 `{ ok: false, errorCode: "ai.parseError", rawText, detail? }`：**原始文本完整保留**，不丢弃、不自动覆盖已有输入或历史；界面在原文编辑框中展示，并说明失败原因/期望字段。
- 恢复步骤：
  1. 保留当前原文（可先复制到剪贴板或临时文档）；
  2. 按提示修正 JSON（补齐锚点字段、把字段类型改对、把分组 `type` 改成三个协议值之一、去掉多余说明文字）；
  3. 点「重新解析」；成功后再预览结构化结果与执行动作；
  4. 若模型反复不按结构输出，可在补充要求里强调“只输出 JSON，不要解释”，或换模型/改用手动编辑；仍不建议把未校验的文本当作结构化结果写入数据。
- 直接 API 返回了文本但结构校验失败时，结果带 `rawText` 进入原文保留与手动恢复流程（`ai.parseError`），不会自动丢失已生成文本；若响应根本不是可识别的模型文本（`ai.invalidResponse`），则没有结构化原文可保留，只能重试或改协议/地址/手动模式。
- 是否允许在解析失败时“仅保存原文”以及是否写历史，以最终实现为准；无论哪种，原文都不会因解析失败而从界面消失。

## 8. 应用动作与历史记录

### 8.1 结果应用（当前实现/页面以最终落盘为准）

- **岗位分析 / 岗位匹配**：结果展示/复制；点「保存到历史」写入「AI 历史记录」；不自动修改岗位或匹配记录（桌面版的岗位分析/匹配结果字段不由浏览器版写入）。
- **简历生成**：解析成功后「创建新简历」调用 `createGeneratedResume`：以本地“我的资料”为底稿，把生成结果（标题、摘要、经历/项目条目与 bullets、技能）合入一份新的 v2 简历并保存到 `resume_record`（`source='ai'`、`template='classic'`、`document_version=2`、语言按界面选择）；不覆盖任何既有简历；身份/联系方式只来自本地“我的资料”，不在发给模型的 Prompt 里；标题最多 256 字符，缺失时拒绝并给出错误。成功后提示“已创建简历《…》”并提供「去简历库查看」；失败提示重试。
- **简历润色**：解析成功后「写回所选字段」调用 `updatePolishedField`：只有目标字段仍存在且当前值与发起润色时一致才写回，并递增简历 `revision`；若字段已被删除/结构变化/内容已改，会以 `stale` / `changed` / `notFound` / `invalidDocument` 拒绝写回（不盲目覆盖），界面分别提示“简历内容已变化/目标字段内容与生成时不一致/找不到目标简历/不是可编辑的 v2 文档”；需要重新选择字段再试。写回后保存到当前数据集。
- **面试准备**：解析成功后「保存为题库」调用 `saveInterviewPrepRecord`，写入 `question_bank_record`（三类题组、`answerHint` 映射为库内 `answer_hint`，岗位/简历标题快照，模型名或 `manual`），在 `/interview` 的面试准备页签查看（提供「去面试准备查看」）；手工新增准备集也写入同一类历史。
- **所有工作流**都提供「保存到历史」：`jd_analysis` / `job_match` 的主按钮就是「保存到历史」，`resume_generate` / `resume_polish` / `interview_prep` 的主按钮分别是「创建新简历」/「写回所选字段」/「保存为题库」，并另有次按钮「保存到历史」。应用动作**不会**自动替你保存历史（`AiPage.test.tsx` 已断言创建简历不自动写历史），需要留档时显式点击。所有写回动作都走本地事务保存；保存失败按自动保存失败语义回滚并提示，不出现“界面显示已写回但数据库没保存”的假成功。

### 8.2 历史记录（页面「AI 历史记录」）

- 字段：`id`、`createdAt`、`workflow`、`mode`（`direct` / `manual`）、`provider`、`model`、`title`、`jobId?`、`resumeId?`、`promptText`、`rawText`、`result`。不含 API Key。页面说明“保存在当前数据集，不含 API 密钥；不会自动裁剪或清理。”
- 入口：结果区「保存到历史」；历史卡片可「查看」（弹窗展示工作流/模式/服务商/模型/保存时间/关联岗位与简历、Prompt 原文、模型原文、解析结果）、「删除」（就地 Popconfirm 确认）与「清空历史记录」（危险确认弹窗，显示将清空的条数）。
- 存储：当前数据集的 SQLite `app_setting` 键 `browser.ai.history`（JSON 数组，经 `platform.db`）；无数据库时回退 IndexedDB `prefs` 同名键。读取时只保留白名单字段并丢弃损坏条目；因为它在 SQLite 中，**会随当前数据集的全量备份导出/导入**；换数据集后历史也随之切换。
- 无自动裁剪/条数上限；长期使用会增大数据库体积，请定期清理不需要的历史。
- 操作：单条删除、清空历史（带二次确认）；删除只影响本地历史，不会撤销已经写回的简历字段/题库，也不会删除模型服务商侧的记录；已导出的旧备份里仍可能包含旧历史。
- 历史是本地敏感数据：含 Prompt 与模型原文，可能包含公司名、经历等个人信息；不要在共享设备保留，清站点数据/删数据集/清历史都会减少本地副本。
- 手动模式下可在离线时保存历史；历史不会自动记录每次请求，只有点击「保存到历史」才写入历史；「创建新简历」「写回所选字段」「保存为题库」是独立的数据写回，不会同时保存 AI 历史。
- 历史记录与桌面版 `/assistant` 会话不是同一份数据；桌面 AI 任务、用量、助手消息不进入浏览器历史，浏览器历史也不会在桌面界面展示。

## 9. 离线、批量与流式

| 场景 | 浏览器版 | 替代方式 |
| --- | --- | --- |
| 离线时生成 Prompt / 复制 / 解析 / 手动编辑 / 保存历史 | 可用（本地逻辑） | 模型推理在别处完成（另一个有网设备或服务）；应用外壳离线可用 |
| 离线时 API 直连 / 测试连接 | 不可用，`ai.offline`；页面自动切到手动协作并提示；离线横幅显示“当前离线，已保存的数据仍可编辑” | 恢复网络后再切回直连；或继续手动协作 |
| 批量匹配、批量分析、批量生成 | 不支持；一次一个工作流 | 逐个运行；桌面版批量匹配/对比 |
| 流式输出/边生成边看 | 不支持；等完整响应后一次解析 | 换更快模型/缩短输入；桌面版流式生成 |
| 多轮追问/助手工具/自动写入 | 不支持 | 桌面版 `/assistant`；浏览器AI只给结果与有限的显式写回动作 |
| 自动重试/后台继续/关闭页面后继续 | 不支持；关闭页面中止请求 | 手动重试；桌面版后台任务 |
| 自动投递、邮件草稿、联网调研、OCR/语音/图像 | 不支持 | 桌面版；手动复制内容到其它工具 |
| 真实 provider 连通性（CORS） | 取决于服务商配置与网络 | 手动模式、自控 CORS 网关、桌面版 |

## 10. 测试与验证

> 截至本轮文档更新（2026-12-29 界面融合返工，起点 `f5d9687d`）：AI 内核与页面逻辑未改，`/ai` 仅统一页头、Card、Tag、按钮与间距，并作为浏览器额外导航项追加。本轮已实测：pages-library 定向 72 tests（资料箱/搜索/AI 页面返工）、lead-owned 定向单测 27 files / 206 tests、`cjkRatchet` 19 passed / 1 skipped。上一版 AI 内核 + 页面/仓库单测 **8 个文件 / 108 项通过 / 0 失败**、`tsc` 0 errors、`build:browser` 成功作为历史基线继续有效（证据 `runtime/browser-verification-20261228-2320/`）。最终全量单测 `1303 个测试文件全部通过；10402 passed / 1 skipped / 0 failed（耗时 1257.07s；日志 unit-final-clean2.log，代码冻结后独占运行）`、最终全量 E2E `155 用例 = 47 passed / 108 skipped / 0 failed（日志 e2e-final-verified3.log；截图 shots/e2e-final-verified3/ 73 张）`、静态检查 `全部通过：format:check、lint（0 errors，128 warnings）、typecheck、桌面 build、build:browser、pnpm audit（无已知漏洞）、结构守卫 17 passed、docs registry/PII`、最终提交 `be0b7252`（实现）+ `391b178e`（测试）+ 本文档提交（main HEAD）、Pages 部署见最终交付报告（`pages-live/pages-live-report.json`）、线上版本 `browser/browser-version.json`（部署后 commit 为本次 main HEAD）、线上实测 `pages-live/pages-live-report.json` 与最终交付报告（部署后实测）。**E2E 使用 mock OpenAI，不调用真实模型**；真实 provider 的 CORS、限流、计费与超时需人工验证。

- 内核单元（上一版已通过，本轮未改）：`frontend/src/browser/core/ai/__tests__/{prompt,parsing,transport,service,history,run}.test.ts`（输出结构/别名与分组校验、Prompt 围栏与 scope、OpenAI/Anthropic 路径与请求头、401/429/5xx/超时/取消/网络/CORS 归类与 Key 脱敏、密钥默认不落盘/记住/删除、同意首次与范围变化重授、历史保存/删除/清空及 `app_setting`/prefs 双路径、无数据库降级等）。
- 页面/仓库（上一版已通过；本轮页面布局统一返工后经 pages-library 定向 72 tests 与页面复核）：`frontend/src/browser/features/ai/__tests__/aiRepository.test.ts`（10 项：岗位字段最小化、简历/资料读取、生成新简历、字段变更/不存在/非 v2 拒绝写回、题库写入与 `answer_hint` 映射等）与 `AiPage.test.tsx`（5 项：深链 + 生成/复制 Prompt + 解析失败恢复 + 保存历史；生成结果创建简历且不自动写历史；按深链写回所选字段；记住密钥 + 精确 scope 同意一次 + 运行；删除已记住密钥）。
- **E2E（上一版基线，AI 流程未改）**：`frontend/tests/browser/ai.spec.ts`（仅 `chromium-desktop` 运行，2 个用例）：
  - `manual workflow: deep link, prompt, parse failure recovery, valid parse and history`：从岗位行深链 `/ai?workflow=jd_analysis&jobId=...`，切到手动协作，生成/复制 Prompt；输入非法 JSON 显示解析错误并保留原文；粘贴合法 JSON 解析成功；保存到历史后刷新页面仍在。
  - `direct mode: remembered key, consent, mocked OpenAI request, 401 failure and key deletion`：记住合成 Key 并保存后不回显；首次运行弹出「发送前确认」，同意后向 mock `/chat/completions` 发送请求（Key 只在 Authorization 头，不在请求体）；同 scope 再次运行不再询问，401 显示错误且不回显 Key；删除已记住密钥后刷新仍显示未记住。
  - E2E 用 Playwright 路由拦截 mock OpenAI 响应与 CORS 预检，不依赖真实密钥；本轮截图在 `runtime/browser-ui-remediation-20261229-f5d9687d/shots/e2e-final-verified3/`（`chromium-desktop-ai-manual.png`、`chromium-desktop-ai-direct.png`），上一版截图在 `runtime/browser-verification-20261228-2320/screenshots-final/`。本轮 `navigation-shell.spec.ts` 验证「AI 协作」为额外导航项（全量 21 项含 `AI 协作`），页面统一页头经截图复核；`smoke.spec.ts` 的 `renders every retained route and the trimmed-route explanation page` 继续覆盖 `/ai` 路由渲染；其他 4 个项目不执行扩展 AI 流程。
- **安全边界验证**：`service.test.ts` / `AiPage.test.tsx` 覆盖密钥默认不落盘、记住/删除、请求体/配置/历史不回显 Key；`transport.test.ts` 的 `redacts the exact key, bearer tokens and sk- patterns, then truncates` 与 `maps 401/403 to ai.auth and 429 to ai.rateLimit without leaking the key` 覆盖错误脱敏；`prompt.test.ts` 断言各工作流只发送 scope 内资料；脱敏上下文由 `domain/aiContext.ts`、`domain/profileEntries.ts`（跳过私密字段与照片）、`domain/resumeDocument.ts` 构造；`aiRepository.test.ts` 断言生成简历文档不含电话/照片；备份凭据剥离与残留扫描见 `core/backup/credentials.test.ts` 及上一版桌面往返结果（`llm_api_keys_empty=true`、`residual_secret_leaks=[]`）；`pwa.spec.ts` 断言缓存仅含静态外壳，不含 `/api`、业务库或备份包。运行时控制台/日志抓取未单独做自动化审计。
- **全量单测**：上一版最终结果 **1301 个测试文件全部通过；10390 passed / 1 skipped / 0 failed**（耗时 1619.11s；日志 `runtime/browser-verification-20261228-2320/unit-final2.log`），仅作历史基线；本轮最终全量单测 `1303 个测试文件全部通过；10402 passed / 1 skipped / 0 failed（耗时 1257.07s；日志 unit-final-clean2.log，代码冻结后独占运行）`、静态检查 `全部通过：format:check、lint（0 errors，128 warnings）、typecheck、桌面 build、build:browser、pnpm audit（无已知漏洞）、结构守卫 17 passed、docs registry/PII`。
- **当前实测边界**：以上为本地单元/页面测试、mock 网络与真实浏览器流程，**E2E 不调用真实模型**；AI 的真实 provider / CORS / 计费 / 限流行为需人工验证。真实 provider 连通性无法在 CI 稳定验证，须人工用测试 Key 在目标浏览器/网络下验证并记录结果。

## 11. 维护者注意

- 改 Prompt 或输出结构：同步 `types.ts`、`prompts.ts`、`workflows.ts`、`parsing.ts`、`AiPage`、`domain/aiContext.ts` 与测试；不要只在界面“兼容”而不更新校验。
- 改 `providerKey` 构成或 scope 计算：必须让已有同意失效并重新确认（这是隐私边界，不是小改动）；同时更新同意弹窗文案。
- 改密钥存储键/位置：保持“默认不持久、不进 DB/备份/日志/SW 缓存”；确保导出与测试都能证明 `secrets` 未混入包。
- 新增 provider：更新配置预设、协议请求构造、错误归类、连接测试与同意绑定；不要默认把某个服务商的 Key 自动发给另一个服务商。
- 不要把用户 Prompt、响应原文、API Key 写入结构化日志或诊断信息；错误 detail 只保留脱敏后的状态/错误码。
- 浏览器直连不经过后端，因此桌面版的后端限流、审计、出网代理、系统安全存储在这里都不存在；文档与界面要如实说明，不用“安全代理/本地模型”等不成立的说法。