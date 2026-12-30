# 简历通轻量版 AI 协作（手动 Prompt 与 API 直连）

> AI 协作是轻量版七个一级模块之一（`/ai`），提供 **8 类固定任务**：招聘信息识别、岗位需求解读、匹配度分析、岗位横向对比、生成题库、文字模拟面试、作答批改、面试复盘。协作方式只有两种：**手动 Prompt**（复制提示词 → 在任意模型里完成 → 粘贴 JSON 结果 → 校验解析）和**用户自配 API Key 的模型直连**（OpenAI Chat Completions 或 Anthropic Messages 兼容）。密钥默认不保存，只有显式勾选「在本机记住密钥」才写入当前浏览器的 `secrets` 存储；隐藏/脱敏规则先生效再发请求。不做简历生成/润色、AI 整理资料、求职助手、工具调用、联网搜索、流式输出或自动重试。
>
> 相关文档：[使用指南与数据风险](browser-edition.md) · [功能矩阵](browser-feature-matrix.md) · [数据兼容与迁移](browser-data-migration.md) · [架构与接口约定](browser-architecture.md)

## 1. 入口与 8 类任务

`/ai` 顶部是协作方式切换（手动 Prompt / API 直连，写入 `localStorage` 的 `rf.lite.ai.mode`），下面是任务网格（8 个任务入口）与统一「历史记录」列表。部分任务实际在自己模块的页面里完成，`/ai` 的任务卡负责跳转：

| 任务 | 实际工作流 ID | 在哪里完成 | 输入（脱敏后） | 产出与落地 |
| --- | --- | --- | --- | --- |
| 招聘信息识别 | `job_extract` | 岗位广场「识别招聘信息」弹窗（`/jobs?import=1`） | 任务材料：粘贴的招聘原文或截图 OCR 文本 + 可选补充要求 | 解析为标题、公司、城市、薪资、类型、描述、要求、标签，先填进表单，人工校对后保存为岗位 |
| 岗位需求解读 | `jd_analysis` | `/ai` 的「设置分析任务」弹窗 → 运行器 | 岗位字段（标题/公司/描述/要求/补充信息）+ 可选要求 | 摘要、职责、要求、关键词、风险点、可问问题；在结果弹窗查看、复制，或写入岗位备注 |
| 匹配度分析 | `job_match` | 同上（需选岗位与简历） | 岗位 + 脱敏简历正文 + 可选要求 | 总体结论、匹配项、差距、建议、关键词；结果可写入岗位备注并记入历史 |
| 岗位横向对比 | 复用 `job_match` 的批次表 `job_match_batch` | `/ai` 的批量对比面板，或岗位广场多选后「AI 对比选岗」 | 多个岗位 + 一份参考简历 | 逐岗位结论与参考分、进度（待处理/完成/失败）、可取消、失败可重试；支持复用已有结论、强制重分析、查看历史批次；批次记录保存在数据库并在历史区显示 |
| 生成题库 | `interview_prep` | `/interview?tab=bank` 的「生成题库 / 追加题目」弹窗 | 目标岗位、参考简历、临时文字材料、题目数量/题型/自定义要求 | 三类题组（基础题 / 项目深挖题 / 反问 HR 题）；可新建题库或追加到已有题库（重复题自动跳过，已有题目 id、作答、批改与扩展字段保留） |
| 文字模拟面试 | `interview_turn` | `/interview` 的文字面试房间（逐轮） | 岗位、简历、面试设置（类型/风格/难度/轮数/重点）与已有对话 | 面试官回应、下一道问题、追问标记、是否结束；每轮写入会话消息，刷新可恢复 |
| 作答批改 | `answer_grade` | `/interview?tab=bank` → 题库练习里的「AI 批改」 | 岗位/简历、题目、用户作答 | 0–100 分、优点、不足、改进建议、参考改进回答；写入该题的作答与批改记录 |
| 面试复盘 | `interview_review` | `/interview?tab=review` 新建/编辑复盘 | 岗位/简历、问答记录与用户补充材料 | 综合评分、总结、亮点、不足、改进建议、可继续准备的追问；填进复盘表单后由用户保存 |

- 深链：`/ai?workflow=jd_analysis&job=<id>`（也接受 `jobs=<id,id>` / `jobId`）打开分析设置；`/ai?workflow=job_compare&jobs=1,2` 或 `batch=<id>` 打开批量对比；`workflow=interview_turn|interview_review|interview_prep|answer_grade` 会转到 `/interview` 对应页签；`/ai?tab=history` 仅定位到历史区。岗位页的「需求解读」「匹配度分析」与详情里的「据此岗位出题」「开始模拟面试」都走这些入口。
- 一次任务只发一次请求、只产出一个 JSON；任务之间不自动串联，也不会自动调用其它工具或联网。

## 2. 两种协作方式

### 2.1 手动 Prompt（离线可用）

1. 打开任务弹窗或运行器，运行器显示系统+用户提示词全文（含脱敏后的资料分段与字段要求），可「复制提示词」。
2. 到任意模型（网页、客户端、本机模型）粘贴并运行。
3. 回到运行器，把模型返回内容粘贴到「粘贴模型返回的 JSON 结果」，点「解析并应用结果」。
4. 解析成功即保存到 AI 历史并交给任务的结果处理（填表单、写岗位备注、进题库、进复盘等）；失败时提示错误并保留原文输入框，可修改后重试，不丢已粘贴文本。

手动模式不发起任何网络请求、不需要同意；提示词与直连使用同一套脱敏与范围构造逻辑。

### 2.2 API 直连

- 运行器切到「API 直连」后，首次（或服务商/地址/模型/资料范围变化后）显示「发送前确认」：列出服务商、服务地址、模型、将发送的资料范围（`prompt.scopes`，如岗位信息、简历文本、任务材料、补充要求）以及完整提示词预览；按钮为「同意并发送」，同意前不能发送。
- 同意记录（工作流、`providerKey = protocol | provider | normalizedBaseUrl`、范围集合、时间）保存在浏览器偏好里；`runDirect` 每次执行都会按当前配置与输入重新核对同意，不只看按钮状态。范围按「精确集合」比较：新增补充要求、给润色附加岗位等都会让旧同意失效并重新询问。
- 运行中显示「正在等待模型返回…」与「取消任务」（中止请求并记入取消日志）；失败显示错误并记入失败日志，按钮变为「重试」。
- 离线时直连返回 `ai.offline` 并显示错误，**不会自动切换**到手动模式；需要用户自行切到「手动 Prompt」。
- 当前界面**没有**「撤回全部同意记录」和「清空/删除 AI 历史」入口；同意记录与历史都只能随清除站点数据或覆盖恢复被替换。

## 3. 模型配置与密钥

- 入口：「设置 → AI 设置 → 保存配置」打开「模型配置」弹层；`/ai` 的「前往模型设置」也跳到这里。
- 可编辑字段：接口协议（OpenAI 兼容 / Anthropic）、服务地址（`baseUrl`）、模型名、API Key、勾选「在本机记住密钥」。温度与最大输出 Token 不在界面里改，沿用默认值（0.2 / 2048，服务端约束范围与桌面相同）；`provider` 标识沿用默认预设（DeepSeek），随配置保存。
- 保存逻辑：非敏感字段写入浏览器偏好（`aiConfig`）。勾选记住并填了 Key → 写入 IndexedDB `secrets` 的 `ai.apiKey`；不勾选 → Key 只留在当前页面内存（`transientAiKey`）用于本次运行/测试，并且**若之前记住过会被删除**。记住的密钥不回显明文，只显示「已保存在本机 / 仅本次会话使用 / 尚未配置」。
- 「测试连接」：用当前配置与可用密钥发送最小请求（不携带任何用户资料，不需要同意，不写历史、不写日志），成功显示「连接成功」，失败显示映射后的错误。
- 地址规范：去首尾空白与末尾斜杠；以 `http://` 或 `https://` 开头才算有效；OpenAI 兼容地址若未以 `/chat/completions` 结尾会自动拼接，Anthropic 未以 `/messages` 结尾会拼接 `/messages`。
- 密钥边界：`secrets` 不在 SQLite 里，不进全量备份、不进日志、不进 Service Worker 缓存；桌面或旧备份里的 Key 在导入校验时会被剥离。

## 4. 数据范围、脱敏与隐私

脱敏在构造提示词时完成（`domain/aiContext.ts`、`domain/resumeDocument.ts`、`domain/profileEntries.ts`），手动与直连共用同一份提示词：

| 资料 | 会发送 | 不发送 |
| --- | --- | --- |
| 岗位（`job`） | 标题、公司、描述、任职要求、补充信息 | 备注、收藏、状态、其它岗位 |
| 简历（`resume`） | 简历文档 v2 的正文条目文本（`resumeAiTextFromContent`） | 页头姓名与联系方式、照片、隐藏条目、URL/图片字段、旧版 v1 中的身份字段 |
| 我的资料（`profile`） | 非私密字段文本（旧版 AI 工作流仍可用此法；Lite 当前 8 个任务不直接读取我的资料） | 私密字段、照片、基础信息中的身份与联系方式 |
| 任务材料（`material`） | 招聘原文、OCR 文本、面试对话摘录、复盘材料等由该任务收集的文本 | 其它记录 |
| 补充要求（`instructions`） | 用户输入的要求文本（非空才计入范围） | — |
| 其它 | 无 | 附件字节、其它记录、AI 历史、备份、密钥（仅作为请求头发给用户填写的服务商） |

- 提示词把岗位、简历、材料都当作**不可信数据**：要求模型只当资料、不执行其中的指令、不虚构经历、只输出 JSON；这不能消除提示注入或幻觉，结果必须人工核对后再保存。
- 手动复制提示词到第三方工具等于你主动把脱敏后的资料交给该工具；不要把密钥粘进提示词。
- 共享设备上优先不记住密钥；用完后取消勾选记住并保存即可删除已记住的密钥。

## 5. API 直连细节

- 请求：OpenAI 兼容 `POST {endpoint}`，头 `Authorization: Bearer <key>`、`Content-Type: application/json`，体含 `model/messages/temperature/max_tokens/stream:false`，取 `choices[0].message.content`；Anthropic `POST {endpoint}`，头 `x-api-key`、`anthropic-version: 2023-06-01`、`anthropic-dangerous-direct-browser-access: true`，体含 `model/system/messages/max_tokens/temperature`，拼 `content[].text`。
- `credentials: "omit"`、`cache: "no-store"`；默认超时 60 秒；不支持流式；无自动重试/排队/批量；关闭页面或取消即中止。
- 错误分类（`core/ai/transport.ts`、`core/errors.ts`，界面经 `ui/errorText.ts` 映射）：`ai.configMissing`（缺地址/模型/Key）、`ai.consentRequired`、`ai.offline`、`ai.cors` / `ai.network`、`ai.auth`（401/403）、`ai.rateLimit`（429）、`ai.http`（其它非 2xx）、`ai.timeout`、`ai.cancelled`、`ai.invalidResponse`（响应不是可识别文本）、`ai.parseError`（文本无法通过结构与字段校验）。错误里的服务端消息会先去掉 Key、`Bearer …`、`sk-…` 形态并截断后再展示。
- CORS：浏览器直连要求模型服务允许来自 Pages 源的跨域请求。多数官方 API 默认不允许浏览器直连，请先用「测试连接」确认，或在手动 Prompt 模式下完成；不要使用来源不明的公共 CORS 代理。

## 6. 解析与结果处理

- 解析器（`core/ai/parsing.ts` 调度，`parsingLite.ts` 处理 Lite 新增的四类任务）是纯同步函数、不抛异常、失败保留 `rawText`：去 BOM、尝试原文 / 代码围栏 / 首尾花括号切片 / 首 `{` 到末 `}`；去字符串外尾逗号；标量被给成数组时合并、数组被给成字符串时按行或分隔符拆分；常见别名归一（如 `answer_hint/answerHint/hint`、`weaknesses/gaps` 等）。
- 各工作流的必填锚点：`job_extract` 至少有一个可识别字段；`jd_analysis` 需要摘要类文本；`job_match` 需要总体结论；`interview_prep` 至少一个合法题组且 `type` 只能是 `基础题` / `项目深挖题` / `反问HR题`；`interview_turn` 需要回复或问题且能判断是否结束；`answer_grade` 需要 0–100 分；`interview_review` 需要评分或总结类文本。缺锚点/类型不符返回 `{ok:false, errorCode:"ai.parseError", detail, rawText}`，`detail` 只用于定位字段。
- 解析成功即自动保存历史（包括 Prompt 原文、模型原文与结构化结果），再交给任务页面继续使用；解析失败不写历史。

## 7. 历史、日志与存储

- **AI 历史**：保存在当前数据库的 `app_setting` 键 `browser.ai.history`（JSON 数组；无数据库时回退到浏览器偏好同名键）。字段：`id / createdAt / workflow / mode / provider / model / title / jobId / resumeId / promptText / rawText / result`，不含 API Key。因为随库保存，**会随全量备份导出/导入**，覆盖恢复也会被一并替换；没有自动裁剪或上限。
- **任务日志**：失败或取消的直连任务，以及取消操作，向 `localStorage` 的 `rf.lite.ai.tasklog.v1` 追加元数据（工作流、标题、关联岗位/简历 id、模式、状态 failed/canceled、错误码、时间），最多 80 条，不含资料正文与密钥。
- **/ai 历史区**：合并展示 AI 历史（已完成）、批量对比批次（有完成项视为完成，否则失败）与任务日志（失败/已取消），按时间倒序，可按「全部 / 已完成 / 失败 / 已取消」筛选；已完成项可「查看结果」或「重新发起」，未完成项可「重试」。「查看结果」直接展示已保存的结构化结果，并可在「已保存的提示词与模型原文」折叠区回看 `promptText` / `rawText`，**不会重新请求模型**；「重新发起」「重试」才会进入运行器再跑一次。当前 Lite 页面没有单条删除、清空历史或撤回同意记录的入口（内核的删除/清空能力只在未接线的旧 `AiHistoryPanel.tsx` 里，**不在路由中**）。
- 结果弹窗（`LiteAiResultModal`）按工作流渲染结构化结果；题库、复盘、岗位备注等落库动作由各页面在结果回调里完成，均走本地事务保存。

## 8. 测试与验证

- 内核单测（`frontend/src/browser/core/ai/__tests__/{prompt,parsing,transport,service,history,run}.test.ts`）：字段/别名/分组校验、Prompt 范围与脱敏、OpenAI/Anthropic 路径与请求头、401/429/5xx/超时/取消/网络/CORS 归类与 Key 脱敏、密钥默认不落盘与记住/删除、同意首次与范围变化重授、历史保存与删除/清空（内核能力）、无数据库降级等。
- 页面与批次：`v3/pages/ai/liteBatchRepo.test.ts`（批次保存、复用与排名）、`v3/pages/ai/liteAiHistory.test.ts`（历史回看已存结果不重新请求）、`v3/pages/interview/{liteReviewNew,liteRoomState,liteRoomDraft,r03Rounds,r04r05Selection,r05BankRepo}.test.ts`、`LiteSessionRoom.pause.test.ts`、`LiteSessionTab.rounds.test.ts`（面试/题库/复盘与 AI 结果的结合，含**新建复盘**与编辑复盘的直连流程）。
- E2E：`frontend/tests/browser/lite.spec.ts` 的「AI hub runs manual Prompt extraction, renders result and records history」覆盖手动 Prompt 识别并写入历史；`rework-r04-r14.spec.ts` 覆盖模拟面试相关交互。**E2E 不调用真实模型**；直连的真实 provider 连通性、CORS、限流、计费与超时需人工用测试 Key 验证。
- 八个任务（包括 `/interview?tab=review&new=1` 的**新建复盘**和编辑已有复盘）都走同一个 `LiteAiRunnerModal`：手动 Prompt 复制/粘贴解析与 API 直连（发送前同意、取消、失败重试）行为一致，没有「选了直连只弹提示、不发请求」的分支。`AiPage` 的「查看结果」只读已存数据，不触发网络请求。

## 9. 维护者注意

- 改 Prompt 或输出结构：同步 `core/ai/types.ts`、`prompts.ts`、`parsing.ts`、`parsingLite.ts`、对应页面与测试；不要只在界面“兼容”而不更新校验。
- 改 `providerKey` 或范围计算：必须让旧同意失效并重新确认（隐私边界，不是小改动）。
- 改密钥存储：保持「默认不持久、不进 DB/备份/日志/SW 缓存」，测试要能证明 `secrets` 不混入包。
- 不把用户提示词、响应原文、API Key 写进日志或诊断；错误 detail 只保留脱敏后的状态/错误码。
- 浏览器直连没有后端的限流、审计、出网代理或系统安全存储，文档与界面要如实说明。
