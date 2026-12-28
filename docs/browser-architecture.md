# 浏览器预览版架构与接口约定

> 本文是 ResumeForge 浏览器版（PWA）的现役架构说明与跨模块接口冻结文档。功能矩阵与裁剪清单见 [browser-feature-matrix.md](browser-feature-matrix.md)，数据迁移规则见 [browser-data-migration.md](browser-data-migration.md)，部署与回滚见 [browser-pages-deployment.md](browser-pages-deployment.md)。

## 目标与边界

- 浏览器版是一个独立构建口味（`VITE_BROWSER_MODE=1`，构建产物 `frontend/dist-browser/`，base 固定 `/ResumeForge/`），不改变桌面构建与 `VITE_DEMO_MODE` 只读演示快照。
- 数据只保存在当前浏览器：IndexedDB 持久化真实的桌面同构 SQLite（`resume_forge.db`）与附件字节；首发无账号、无云同步。
- 业务数据写回与桌面 2.6.6 完全一致的 schema（revision `0042_job_queue_only`、epoch 2、备份格式 7），桌面不认识的记录与表原样保留。
- 不新增后端运行时依赖；Pages 上只有版本化静态资源和 PWA Service Worker。

## 目录与职责

```text
frontend/src/browser/
  platform/contracts.ts      # 公共接口（冻结）：页面与仓储只依赖这里
  platform/context.tsx       # React Context + useBrowserPlatform()
  platform/impl.ts           # 平台装配（主 Agent）
  core/                      # 数据与安全内核（主 Agent）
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
  features/<feature>/        # 各业务垂直切片：repository + page + 组件 + 样式
  ui/                        # 外壳、导航、错误文案映射、版本抽屉等共享 UI
  generated/desktopContract.json  # 由后端冻结生成的 schema/目录契约
```

### 冻结文件归属

| 归属 | 可写路径 |
|---|---|
| 主 Agent | `frontend/src/main.tsx`、`appRoutes.tsx`、`vite.config.ts`、`package.json`、`pnpm-lock.yaml`、i18n 公共索引、`CHANGELOG.md`、`.github/workflows/pages.yml`、`core/**`、`platform/**`、`ui/**`、`domain/**`、`docs/browser-architecture.md`、`docs/browser-data-migration.md`、`docs/browser-pages-deployment.md`、`docs/browser-feature-matrix.md`、`docs/browser-edition.md`、`docs/browser-ai.md` |
| 测试工作包 | `frontend/src/browser/core/**/*.test.ts`、`frontend/src/browser/test/**` |
| AI 工作包 | `frontend/src/browser/core/ai/**`（types 可扩展）、`frontend/src/browser/features/ai/**`、`frontend/src/i18n/messages/browser/{zh-CN,en-US}.ai.ts` |
| PWA / 版本工作包 | `frontend/src/browser/core/{pwa,version}.ts`、`frontend/src/browser/pwa/**`、`frontend/scripts/build-browser-version.mjs`、`frontend/scripts/build-browser-sw.mjs`（如需要）、`frontend/public/browser/{manifest.webmanifest,sw.js,icons/**}`、`frontend/src/i18n/messages/browser/{zh-CN,en-US}.pwa.ts`；构建/工作流改动由主 Agent 落盘 |
| 资料库工作包 | `frontend/src/browser/features/profile/**`、`frontend/src/i18n/messages/browser/{zh-CN,en-US}.profile.ts` |
| 岗位工作包 | `frontend/src/browser/features/jobs/**`、`frontend/src/i18n/messages/browser/{zh-CN,en-US}.jobs.ts` |
| 简历工作包 | `frontend/src/browser/features/resumes/**`、`frontend/src/i18n/messages/browser/{zh-CN,en-US}.resumes.ts` |
| 进度与提醒工作包 | `frontend/src/browser/features/tracker/**`、`frontend/src/i18n/messages/browser/{zh-CN,en-US}.tracker.ts` |
| 面试工作包 | `frontend/src/browser/features/interview/**`、`frontend/src/i18n/messages/browser/{zh-CN,en-US}.interview.ts` |
| 附件与搜索工作包 | `frontend/src/browser/features/materials/**`、`frontend/src/browser/features/search/**`、`frontend/src/i18n/messages/browser/{zh-CN,en-US}.materials.ts`、`...browserSearch.ts` |
| 文档工作包 | `docs/browser-feature-matrix.md`、`docs/browser-edition.md`、`docs/browser-ai.md`、`docs/browser-data-migration.md`、`docs/browser-pages-deployment.md`（与主 Agent 协调修改） |

同一文件同一时间只有一个写入者。`src/i18n/messages/zh-CN.namespaces.ts`、`en-US.ts`、`en-US.core.ts` 等公共索引只由主 Agent 修改；各功能只改自己的 `browser/zh-CN.<ns>.ts` / `browser/en-US.<ns>.ts` 成对文件（ns 为 common/home/data/profile/jobs/resumes/tracker/interview/ai/materials/search/pwa），聚合于 `messages/{zh-CN,en-US}.browser.ts`，key 前缀形如 `browserJobs.*`。新命名空间已由主 Agent 预登记。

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
- 发送前对资料脱敏：岗位文本仅岗位字段；简历/资料库上下文剔除姓名、电话、邮箱、照片、住址等身份与联系方式；不发送任何 API Key 之外的凭据。
- 手动协作离线可用：五类工作流均提供可复制 prompt、明确 JSON 字段结构、粘贴结果解析、校验与人工编辑恢复入口；解析失败不丢原文。
- 批量 AI、流式输出、自动投递/助手/邮件等需要后端编排或浏览器自动化的能力不在首发范围，见功能矩阵。

## PWA 与更新

- `public/browser/manifest.webmanifest` 与图标作用域固定在 `/ResumeForge/`；Service Worker 仅缓存版本化静态 app shell（HTML、JS、CSS、WASM、图标、版本 JSON），不缓存 `/api`、个人数据、备份包、AI 响应或第三方资源。
- 新 SW 安装后停在 waiting；应用提示“立即更新/稍后”。有未保存编辑时先阻止强制替换并引导保存/等待；用户确认且保存完成后才发送 `SKIP_WAITING` 并刷新。
- 版本 metadata 由构建脚本生成静态 `browser-version.json`（包含浏览器构建版本、main commit、构建时间、最新桌面 Release、未发布/相对 Release 的整理摘要、最低数据格式与最低桌面版本）；release.published 触发重建，代码仍取 main。

## 测试与验证

- 单元：`src/browser/**/*.test.ts(x)` 使用 Vitest；SQLite 相关测试使用 `@vitest-environment node`，IndexedDB 使用 `fake-indexeddb`。
- 端到端：`frontend/tests/browser/`（Playwright）；Chromium/Firefox/WebKit 桌面项目与 Android/iPhone 仿真项目；真实构建产物通过 `vite preview` 或静态服务器加载。
- 不把移动端仿真结果写成真机结果；iOS/Android 实机测试未执行。

## Stage A 验证摘要（2026-12-28）

- 真实桌面 API/DB 流程生成虚构样本：2 个数据集、57+2 条业务行、3 个附件/图片、全局模型与网络配置、邮箱账户/凭据。
- 浏览器导入嵌套格式 7 → 实际新增/修改记录 → 刷新重开验证 IndexedDB 持久化 → 导出单包格式 7。
- 桌面 2.6.6 官方导入接口成功导入；根数据集表计数仅 `job` 从 3 变 4（唯一的浏览器新建记录），其余无差异；第二数据集零差异；3 个附件 SHA-256 在源包/浏览器/桌面落盘一致；合成 API Key、代理口令、邮箱凭据全部剥离。
- 证据目录：`runtime/browser-stage-a-20261228-2120/`（未跟踪，含 `stage-a-v2-comparison.json`、截图与 trace）。