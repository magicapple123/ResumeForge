# 浏览器版数据兼容与迁移规则

> **2026-12-30 ResumeForge Lite**：浏览器轻量版只支持单个数据集（IndexedDB + SQLite WASM），保留全量备份导出、浏览器内全量覆盖恢复（校验来源/格式版本/完整性/附件/关联/可用空间，恢复前允许先导出当前数据，失败或取消不改动原数据）与导出备份并迁移到真实桌面完整版；不支持多数据集切换/管理、合并导入、桌面备份导入浏览器、回收站、自动恢复点与后台自动文件备份。删除岗位/简历/资料/题库等记录须明确目标与影响范围、提示不可撤销，确认后直接删除；任何 API Key、密码、凭据、授权信息在导出前剥离，不得进入备份。桌面迁移需在隔离数据目录中核对记录数、字段值、附件哈希、题库作答与关联关系，不能只看导入接口返回成功。下文格式规则仍以 `frontend/src/browser/core/` 与 `backend/app/services/data_backup/` 实际实现为准。
>
> 面向维护者与需要跨端搬运数据的用户。浏览器版的数据库与桌面版 2.6.6 同构，但**导入校验比桌面更严格**：浏览器版只接受当前 schema revision，不负责把旧桌面库升上来。本文所有格式、表结构和错误码以 `frontend/src/browser/core/` 与 `backend/app/services/data_backup/` 的实际实现为准；按钮名称以最终界面为准。
>
> **2026-12-29 界面融合返工**：本轮起点 commit `f5d9687d`，线上地址 <https://magicapple123.github.io/ResumeForge/> 保持不变；数据 schema、IndexedDB 版本、备份格式与内容、站点 origin 均未改动，无新增依赖。本文的兼容性规则与格式数字全部继续有效；线上页面仍可导入桌面 format 7 collection/单包。最终测试与线上验收证据见 §9.1/§9.3 与最终交付报告。

相关文档：[浏览器版架构](browser-architecture.md) · [功能矩阵](browser-feature-matrix.md) · [浏览器版使用指南与数据风险](browser-edition.md) · [Pages 部署](browser-pages-deployment.md) · [升级与数据安全](upgrading.md)

## 1. 一句话规则

| 项目 | 当前值 | 说明 |
| --- | --- | --- |
| 桌面版本 | 2.6.6 | 浏览器导出的包由桌面 2.6.6 验证可导入 |
| 备份格式（最高） | 7 | 写包时按内容分级为 7 / 6 / 5 / 2 / 1，不写 3 |
| schema epoch | 2 | 没有 `app_schema_epoch` 表的 1.x 库一律拒绝 |
| 数据库 revision | `0042_job_queue_only` | 浏览器只接受这一个 revision，不迁移旧桌面库 |
| 浏览器数据模型版本 | 2（`BROWSER_DATA_VERSION`） | 与桌面 schema 无关；升级前先建恢复点 |
| IndexedDB | `resumeforge-browser` / v1 | 9 个 object store；业务数据在 SQLite 字节里 |
| 空工作区模板 | `frontend/public/browser/empty-v7.db` | 由后端真实迁移生成的空库，1,708,032 字节 |
| 库内表数量 | 137 张 | 96 张应用表 + `alembic_version` + 40 张 FTS5 影子表 |
| 导入范围 | 单包 1–7；嵌套整包 4–7 | 单包 1–7 含带 extras 的单包；collection 仅 4–7 |
| 导出形态 | 桌面可导入的单包（`type=dataset`） | 根 `resume_forge.db` + 其余数据集 `datasets/<id>.db` |
| 凭据 | 一律剥离 | 导出与导入都不保留模型 API Key、搜索/语音 Key、代理口令、邮箱授权凭据 |

记忆口诀：**桌面 2.6.6 能读当前 revision 的库；浏览器只认 0042，但导出的单包桌面 2.6.6 能读。** 本轮界面返工不改以上任何值（schema / IndexedDB / 备份格式与内容 / origin）。

## 2. 兼容矩阵

| 来源包 | 浏览器导入 | 说明 |
| --- | --- | --- |
| 桌面 2.6.6「导出全部数据集」（format 7、`type=collection`） | 支持 | Stage A 原型与上一版最终 UI 往返均已实测；子包逐份校验后各导入为一份新数据集 |
| 桌面 2.0+「导出全部数据集」（collection format 4–7） | 支持 | 代码路径支持；format 5/6/7 需对应全局段；1–6 的浏览器侧逐格式路径由单元/样本测试覆盖 |
| 桌面单数据集包或带 extras 的单包（format 1–7） | 支持 | 1/3/4/5/6 的样本见 `backend/tests/fixtures/backup-formats/`；格式矩阵与往返覆盖见 §9.1 |
| 带 API Key 的包（format 3 或 `api_key_included:true`） | 支持但强制剥离 | 导入成功，密钥不恢复；预览与结果如实展示剥离计数 |
| 1.x 备份包（库内无 `app_schema_epoch`） | 拒绝（`backup.unsupportedSchema`） | 2.0 与浏览器版都不做 1.x 原地升级；按 [升级与数据安全](upgrading.md) 处理，不要用 2.6.6 反复尝试 |
| 桌面旧 revision（如 0041）的 2.x 包 | 拒绝（`backup.unsupportedSchema`） | 浏览器不跑桌面 Alembic 迁移；先用桌面 2.6.6 打开（自动升级）后重新导出 |
| 未来 revision / epoch（如 0043、epoch 3） | 拒绝（`backup.unsupportedSchema` 或 `backup.invalidManifest`） | fail-closed，不静默降级；等浏览器版升级到支持该结构的版本 |
| 未来格式（format > 7、global 段版本不认识） | 拒绝（`backup.unsupportedVersion`） | 错误会给出“来自更新版本 / 需要升级”的方向 |
| 嵌套过深（子包内再套 collection 或子包夹带全局成员） | 拒绝（`backup.unsupportedCollection`） | 外层只允许 `datasets/<id>.zip` 这一种嵌套 |
| 损坏、被篡改、缺数据库、行数或附件不符 | 拒绝 | 整个包失败前不写入工作区；错误码见第 7 节 |
| 桌面自动备份的裸 `.db` 快照 | 不支持 | 浏览器只接受带 `manifest.json` 的 ZIP 备份包 |
| 浏览器导出包 → 桌面 2.6.6 导入 | 支持 | Stage A 原型与上一版最终 UI 往返均已实测：桌面导入返回 200，附件 SHA-256 与行数核对通过（见 §8.2）；本轮数据内核未改 |

最低版本提示：导入预览的“建议最低桌面版”由 `minimumDesktopVersion(format)` 给出——format 7 为 **2.6.6**，format 1–6 为 **2.0.0**；旧 revision/结构不支持时错误参数 `requiredVersion` 指向当前契约 **2.6.6**、`expectedRevision` 指向 `0042_job_queue_only`；未来格式/结构则提示升级到高于 2.6.6 的版本。界面文案以 `ui/errorText.ts` 的本地化映射为准。

## 3. 导入校验流水线（先验后写）

浏览器导入全程在内存中完成，**不会把 ZIP 解压到磁盘**，也不会触碰当前工作区，直到所有校验通过。

### 3.1 ZIP 预检（中央目录）

实现：`frontend/src/browser/core/backup/archive.ts`。

- 浏览器 UI 在选文件时先检查单文件大小：**超过 512 MB 直接拒绝**（`BackupPanel` 的 `MAX_UPLOAD_BYTES`），不进入 ZIP 预检，当前工作区不动。
- 只读取中央目录做预检，再交给 JSZip；启用 CRC32 校验，读成员时按中央目录声明的大小复核。
- 上限：成员数 `20,000`；累计解压/读取字节 `4 GiB`（`maxUncompressedBytes`）。清单大小上限 4 MiB 由契约声明，浏览器侧是否单独执行以代码为准。
- 拒绝：ZIP64、多卷、加密成员、空路径、绝对路径、盘符、反斜杠、`..` / `.` 段、控制字符、Windows 设备名、超长名字（>255 字节）以及带尾随空格/点的名字。
- **重复成员按 NFC + 小写归一后判重**；同名不同大小写或 Unicode 归一形式也视为重复并拒收（防 ZIP 别名覆盖）。成员解码要求严格 UTF-8。
- 错误归并为 `backup.invalidArchive` / `backup.unsafePath` / `backup.limitExceeded`；界面文案统一说明“当前工作区未改动”。

### 3.2 清单与形态

实现：`manifest.ts`、`single.ts`、`inspect.ts`。

- `manifest.json` 必须是 JSON 对象；`type` 只能是 `dataset` 或 `collection`；`format` 为 1–7 的整数；`api_key_included` 必须是布尔值（单包必需；collection 外层可省略，但子包必须声明）。
- `tables` 必须是非负整数计数；清单的 `alembic_revision` 若存在必须与库内 revision 一致。
- **未知清单字段不丢弃**：`manifestExtrasOf()` 保留未知顶层字段，子包条目的未知字段保留为 `entryExtras`，`datasets/<id>.json` 的未知字段保留为 `extraMetadata`，重导出时写回。
- **未知成员不丢弃**：未识别的 ZIP 成员、未在 `asset_manifest` 中声明但位于资产目录下的文件、未登记的 `fonts/*` 文件都会作为 extras 保存；重导出时若与生成路径冲突，改用 `browser-extras/<scope>/<path>` 命名空间。
- 已知段 fail-closed：`asset_manifest` 必须 `manifest_version=1`；`global_assets.version`、`global_services.version` 必须为 1；未知资产小节字段直接拒绝，避免误读未来格式。
- collection 外层：`datasets[]` 每项必须指向 `datasets/<id>.zip`（`id` 为 `main` 或 16 位小写十六进制）；逐份核对 `sha256`（缺 sha256 时给警告并记录 `collection_without_sha256`）、`size_bytes`、外层 `tables`、`asset_manifest`、`alembic_revision`；子包内不得再含全局成员。
- 单包：根 `resume_forge.db` 必需；同包内其余数据集在 `datasets/<id>.db`，元数据在 `datasets/<id>.json`；根数据集的资产在包根资产目录，其余数据集在 `datasets/<id>/<category>/`。

### 3.3 数据库校验

实现：`validateDb.ts`、`sqlite.ts`、`contract.ts`。

1. 用官方 SQLite WASM（启用 FTS5）载入；桌面快照若为 WAL，先在内存副本里把文件头第 18/19 字节的 WAL 版本归一为 rollback，其余字节不动（`sqlite.ts`）。
2. `PRAGMA integrity_check` 必须为 `ok`；打不开或损坏归为 `backup.integrity`。
3. 必须有 `app_schema_epoch` 且 epoch 恰为 `2`；否则 `backup.unsupportedSchema`。
4. `alembic_version.version_num` 必须恰为 `0042_job_queue_only`；清单声明的 revision 必须一致，否则 `backup.rowMismatch` 或 `backup.unsupportedSchema`。
5. 96 张应用表必须全部存在；出现契约外的表（`sqlite_*`、`knowledge_fts*`、`search_fts_*` 影子表与 `alembic_version` 除外）即拒绝。
6. 行数：清单 `tables` 中的每张表，与库内实际 `COUNT(*)` 逐表比对；不一致即 `backup.rowMismatch`。collection 的外层 `tables` 同样核对。
7. 附件：清单声明的每个附件必须在包内存在，大小与 SHA-256 均一致；清单已有 `missing` / `mismatched` 警告即整包拒绝（`backup.assetMismatch`），不做静默跳过。

> 这里比较的是 **校验前的原始行数**；凭据剥离只清空密钥、删除邮箱凭据行、更新邮箱账户状态，不改变业务表行数，重新计数在剥离后进行。

### 3.4 行数、版本与清单的相互校验

- 根库：清单 `tables` 对根库；`datasets/<id>.db`：外层条目 `tables` 优先，其次 `datasets/<id>.json` 内 `manifest.tables`；`alembic_revision` 与库内实际 revision 不一致直接拒绝。
- 外部资产清单（`asset_manifest`）逐类核对每个文件的 `name` / `size_bytes` / `sha256`；文件自身的字节数也必须与中央目录一致。
- 顶层 summary 计数（`global_llm.profiles`、`global_assets.fonts`、`global_services.sections`）若存在，必须与成员实际数量一致，不一致按 `backup.invalidManifest` 拒绝。

## 4. 凭据剥离规则（浏览器与桌面同源）

实现：`core/backup/sanitize.ts`、`export.ts`、`validateDb.ts`。规则对**导入与导出**同样生效；导出侧还在剥离后做残留扫描。

| 位置 | 处理 |
| --- | --- |
| `llm_config_record.api_key` | 全部置空 |
| `app_setting` 裸密钥前缀行 | 删除（当前契约前缀：`search_deepseek_api_key`、`search_tavily_api_key`、`search_jina_api_key`、`asr_api_key`） |
| `app_setting` 的 `llm_config` JSON | 保留结构，`api_key` 置空；JSON 损坏则删除该行 |
| `mail_credential` | **整表删除**（与“包含 API Key”开关无关） |
| `mail_account` | 状态改为 `reauth_required`，原因写明备份不含授权信息；其余邮箱账户信息保留 |
| `global_llm.json` | 每个 profile 的 `api_key` 与 `config.api_key` 置空；其余字段保留 |
| `global_services.json` | `web_search` 的四个 key 字段、`network.proxy_password`、`asr_profiles` / `embedding_profiles` 的 `api_key` 与 `config.api_key` 置空；其余字段保留 |
| 浏览器 AI 密钥 | 存在 IndexedDB `secrets` store，**从不进入 SQLite、备份包、日志或 Service Worker 缓存** |

- 剥离前先收集“真实密钥”用于残留校验：跳过空值、`********` 开头的掩码/引用和短于 8 字符的值，按文件实际内容匹配。
- 数据库剥离使用 `PRAGMA secure_delete = ON` + 更新/删除 + `VACUUM`；导出前扫描数据库字节与全局 JSON，发现残留即 `backup.secretResidual` 中止导出（不产出“看似成功”的包）。
- 导入时也对剥离后的库做残留扫描；发现残留即拒绝导入。导入包中包含 API Key 时会如实展示剥离计数，不能恢复出可用的 Key。
- 导入后邮箱账户保留但需重新授权；浏览器版不提供邮箱同步，因此该状态在浏览器内只体现为账户数据与提示，回到桌面版后需重新授权。

## 5. 写入语义：默认新建 / 显式替换

实现：`core/importStore.ts`、`core/datasetStore.ts`。预览与写入分离：`platform.backup.inspect(bytes)` 只读完整校验并返回 `BackupPreview`；确认后才调用 `import(bytes, options)`。

### 5.1 默认：另建一份（`mode:"new"`）

- 每份数据集都获得新的浏览器数据集 id（16 位十六进制）；集合包中的每份数据集各自新建，不按源 id 覆盖任何本机数据。
- 名称规则：嵌套 collection 沿用外层 `datasets[].name`（以及子包 `metadata.name`）；浏览器导出的**单包根数据集不写根名称字段**，重新导入时取导入时填写的名称，留空则回落到 ZIP 文件名/默认名（`datasets/` 随包条目的 `name` 仍保留）。与现有名称冲突时自动追加 ` (2)`、` (3)` 等后缀；改名只影响浏览器显示名，不改数据库内容。
- **不改当前活动数据集**（`activeDatasetId` 保持原值）；界面在导入结果中显示“已作为新数据集导入；当前数据集未改变”，并提供「切换到导入的数据集」按钮，由用户决定是否切换。
- 新工作区自带一份空白的“主数据”；按“新建”导入后这份空白数据集仍在，因此随后导出的包会把它作为一份额外的空数据集带上（Stage A 原型与上一版最终 UI 往返实测包中均如此：根数据集 + 空白的初始主数据 + 导入的第二数据集）。不想要它可先删除该空白数据集，或在确认包为单数据集时用“替换当前数据集”。
- 全局配置（`global_llm.json` / `global_services.json` / `global_assets.json` / 字体）：与浏览器已有全局成员**保守合并**——已有 profile、设置、字体优先，缺少的记录才补入；`fonts/active.json`、`fonts/names.json` 只补缺失键；本地同名同名字体保留本地字节。发生合并时结果中带 `global_config_merged` 警告。
- 未知成员保留；保存时与既有 extras 冲突且字节不同的，改用 `browser-extras/import-<n>/<path>` 路径。

### 5.2 显式替换（`mode:"replace"`）

- 只允许**单数据集包**（`prepared.datasets.length === 1`）；集合包选替换会被拒绝（`backup.importFailed`）。
- 必须指定 `replaceDatasetId`；目标不存在即 `dataset.notFound`。
- 替换前先用目标当前完整内容生成恢复点（reason=`import-replace`）：数据库、附件、全局成员、该数据集范围的 extras 都进快照；**恢复点与替换在同一个 IndexedDB 多 store 事务内提交**。
- 替换保留目标原 id、原名称、原 `createdAt`，来源标为 `replaced`；旧附件与旧 extras 删除，换上新内容；恢复点 id 随结果返回，界面应告知用户可在恢复点里找回。
- 集合包、重复 id、校验失败或 IndexedDB 写入失败时，事务中止，原数据与恢复点都不落盘（旧数据不动）。

### 5.3 换数据集与删除前快照

- `platform.datasets.remove(id)` 先自动生成 `dataset-delete` 快照再删除；**最后一个数据集不可删除**（`dataset.lastOne`）。当前活动数据集被删时自动切到 `main`（若仍在）或剩余第一份。
- 从恢复点恢复：`restoreAsNewDataset(id)` 永远创建**新数据集**（新 id，名称带 `(restored YYYY-MM-DD)` 或用户指定名），不覆盖当前数据；恢复的是快照里的数据库、附件、全局成员与 extras。
- 自动文件备份覆盖旧文件前，会把上一代备份作为 `auto-backup-previous` 的 **backup-file 恢复点**保存（存的是整包字节，不是数据库快照）；该恢复点只保留最近一代，下一次覆盖会替换它；用户可下载该文件或按需清理。

## 6. 浏览器本地数据的版本迁移

实现：`core/migrations.ts`、`datasetStore.ts`、`core/idb.ts`。

- IndexedDB 库名 `resumeforge-browser`，版本 1；9 个 store：`datasets`、`assets`、`globals`、`extras`、`prefs`、`secrets`、`recovery`、`backupHistory`、`handles`。
- 每条数据集记录带 `browserSchemaVersion`。当前为 **2**。缺省或旧值按 v1 处理。
- 启动时 `init()` 对每条记录执行迁移；v1→v2 会重新用当前桌面契约校验库（epoch/revision/表集合）、执行凭据剥离、补齐来源/时间/revision/backupFormat/byteSize/assetCount 等派生字段。**它不是桌面 schema 迁移**：旧桌面 revision 的库不能靠它“升上来”。
- 迁移前为每条数据集生成 `data-migration` 快照并写入 `recovery`；迁移失败抛 `storage.migrationFailed`，原记录与迁移前恢复点在库中保留，界面提示刷新或从恢复点恢复。
- 未来版本：`browserSchemaVersion > 2`，或打开 IndexedDB 时遇到 `VersionError`（更新版本应用已升级过本地库），一律 `storage.futureVersion` 拒绝打开，不尝试降级写入。升级应用或回到更新版本后再试。
- 数据库保存语义：`db.mutate()` 在单队列、单事务里执行；提交后导出整库字节，与偏好更新时间在同一个 IndexedDB 事务里写入。SQL/存储失败会先回滚 SQL 事务，并把内存连接重载为**最后一次已持久化的字节**，发出 `saveStatus=error`；本次修改不会留在界面上。`saveStatus` 取值：`idle` / `saving` / `saved` / `error`。
- 数据集里的未知表/未知记录不受浏览器 UI 影响：浏览器只读写自己认识的表；导入导出按原始字节/清单保留。不要把“页面裁剪”理解为“数据删除”。

## 7. 失败与恢复

| 场景 | 行为 | 用户该做什么 |
| --- | --- | --- |
| 备份文件超过 512 MB | 选择文件时即拒绝（`file.tooLarge`），不读取内容 | 回桌面版处理，或拆分数据后分别导出 |
| ZIP 路径不安全 / 重复成员 / 加密 / ZIP64 / 超限 | 拒收，无任何写入 | 换用桌面重新导出的包；不要手工改 ZIP 成员名 |
| 清单缺失/字段非法/未知资产段字段 | 拒收（`backup.invalidManifest`） | 确认包来自桌面 2.6.6；必要时在桌面重新导出 |
| 未来格式或未来 revision | 拒收并提示升级；不会尝试读取 | 升级浏览器版/桌面版；不要把新包喂给旧版 |
| 1.x 包或旧 revision | 拒收（`backup.unsupportedSchema`） | 1.x 按升级文档处理；旧 2.x 先用桌面 2.6.6 打开并重新导出 |
| 数据库损坏、revision/表不符、行数不符、附件缺失或校验不符 | 整包拒收；不部分导入 | 核对校验和；重新导出；不要跳过附件或篡改清单 |
| 凭据残留 | 导入/导出中止（`backup.secretResidual`） | 保留现场并反馈维护者；不要手工写入 Key 后再导出 |
| 替换失败 / IndexedDB 写入失败 / 配额满 | 事务中止，原数据未变（`storage.writeFailed` / `storage.quotaExceeded`） | 先导出全量备份，清理不需要的附件/旧数据集/恢复点后重试 |
| 自动保存失败 | 本次修改回滚到最后一次持久化字节，状态显示保存失败 | 先导出备份；检查存储空间/权限；重试后再编辑 |
| 本地记录迁移失败 | 中止打开并保留原记录与迁移前恢复点 | 刷新重试；或从“设置 → 恢复点”恢复为新数据集 |
| 本地数据版本高于应用 | 拒绝打开，避免旧代码写坏新数据 | 刷新/更新到创建它的浏览器版；不要清站点数据 |
| 导出前发现缺失/校验不符的附件 | 导出仍可完成，但 `incomplete: true` 并带 `assets_missing` / `assets_mismatched`；清单里逐项记录 | 不要把这份包当作完整备份；回桌面版补齐附件后重新导出 |
| 自动文件备份失败 | 记录 `lastErrorCode`，数据本身不变 | 重新授权/重新选择目标，或手动下载全量备份 |

**何时该以恢复点为准**：替换导入、删除数据集、本地数据迁移、自动备份覆盖上一代，都会先留下恢复点。恢复点保存在当前浏览器的 IndexedDB 里，**清除站点数据会一并清除**；重要恢复点应通过“导出全量备份”或“下载备份文件”另存到浏览器之外。

## 8. 导出格式与桌面导入

实现：`core/backup/export.ts`。

### 8.1 包结构

浏览器导出始终是**一个单包**（`type:"dataset"`、`api_key_included:false`），即使包含多份数据集：

```text
manifest.json
resume_forge.db                  # 当前活动数据集（根）
user_files/…                     # 根数据集的资产（按 ASSET_CATEGORIES）
datasets/<id>.db                 # 其余每份数据集
datasets/<id>.json               # 数据集元数据（name / created_at / manifest）
datasets/<id>/<category>/…       # 其余数据集的资产
global_llm.json                  # 有全局模型配置时
global_assets.json + fonts/…     # 有自定义字体时
global_services.json             # 有服务配置时
<未知成员>                        # 原样保留；与生成路径冲突时写入 browser-extras/
```

- 活动数据集放在根 `resume_forge.db`；其余数据集按创建时间排序写入 `datasets/<id>.db`；第二份及以后才会让格式至少为 2。根数据集名称不写入单包清单（单包格式没有根 `name` 字段）；其余数据集在 `datasets/<id>.json` 的 `name` 与 `datasets` 条目中保留名称。
- 备注：浏览器里的“空白初始主数据”若仍在，也会作为一份数据集被带出（见第 5.1 节）。
- `manifest.json` 含 `format`、`app`、`app_version`（2.6.6）、`alembic_revision`（`0042_job_queue_only`）、`exported_at`、`tables`、`api_key_included:false`、`type:"dataset"`、`asset_manifest`、`uncovered:[]`、`uncovered_count:0`，以及未知清单字段和 `datasets` 条目（多数据集时）。
- 格式分级：有 `global_services.json` → 7；否则有字体/`global_assets.json` → 6；否则有 `global_llm.json` → 5；否则多数据集 → 2；否则 1。**不会产出 3**（密钥一律剥离）。
- 附件清单 `asset_manifest` 记录每类资产的 `name` / `size_bytes` / `sha256`，并带 `*_missing` / `*_mismatched` 警告；有缺失或校验不符时结果 `incomplete:true`，界面需如实提示“不完整”。导出校验时对资产字节重算 SHA-256，与 IndexedDB 中记录不符即 `backup.assetMismatch` 中止。
- 默认文件名 `resumeforge-browser-backup-<UTC 时间戳>.zip`；导出完成后返回字节 SHA-256、大小、各数据集行数/表计数/资产清单与凭据剥离计数。
- 备份历史记录（`backupHistory`）只保存元数据（时间、方式、文件名、大小、SHA-256、格式、数据集数、资产数、状态、错误码），不保存包字节；**不随全量备份导出**。
- `uncovered` 固定为空数组：浏览器没有桌面磁盘上那些未入包的目录（字体/运行产物等）；所有业务表都在数据库里，字体/全局成员与 extras 均随包。
- 当前数据集的 SQLite `app_setting` 还会包含浏览器写入的 `browser.ai.history`（AI 历史，JSON 数组）等键；它们不是凭据、不匹配密钥前缀，随库一起导出/导入，属于备份里的敏感内容（见 [browser-ai.md](browser-ai.md)）。浏览器 AI 密钥只在 IndexedDB `secrets`，从不写进 `app_setting`。

### 8.2 桌面 2.6.6 导入证据（Stage A 原型 + 上一版最终 UI 往返）

桌面侧用 `POST /api/settings/datasets/import?name=...` 导入（与桌面“导入备份”同一链路）。浏览器导出的单包会被桌面识别为“导入的新数据集 + 随包数据集”，根库作为主数据集、`datasets/` 作为随包数据集。

**A. Stage A 原型内核实测（2026-12-28，非最终 UI）**

- 样本：桌面 API/DB 流程生成 2 个数据集（主数据 57 行、3 个附件；第二数据集 2 行）、13 个资料板块、2 份简历、2 条进度、2 个提醒、1 个面经 / 1 个题库 / 1 个复盘、1 个邮箱账户与凭据、全局模型与服务配置、多个合成密钥。
- 浏览器导入嵌套 format 7 → 新建记录（新增 1 个岗位、编辑 1 份简历 note）→ 刷新重开确认持久化 → 导出单包 format 7。
- 导出包内含 3 份数据集：编辑后的根“主数据”（58 行，jobs=4，3 个附件）、浏览器初始空白“主数据”（1 行）、导入的“示例第二数据集”（2 行）。这是“默认新建 + 初始空白数据集保留”的预期结果。
- 桌面 2.6.6 导入返回 200；根数据集相对源包只有 `job` 表 3→4（唯一的浏览器新建记录），其余表零差异；第二数据集零差异；3 个附件 SHA-256 在源包 / 浏览器 / 桌面落盘三处一致；导入后 `mail_credential` 0 行、`mail_account` 状态为 `reauth_required`；合成模型 Key、代理口令、邮箱凭据均未出现在包或落盘文件中。

证据目录（未跟踪，不随仓库发布）：`runtime/browser-stage-a-20261228-2120/`

| 证据文件 | 用途 |
| --- | --- |
| `stage-a-v2-comparison.json` | 源包 / 浏览器导出 / 桌面落盘的行数、job 差异、附件 SHA-256、凭据剥离摘要 |
| `stage-a-desktop-import-report.json` | 桌面 2.6.6 导入响应、表行数、导入记录、落盘附件哈希与凭据状态 |
| `stage-a-v2-browser-log.txt` / `stage-a-v2-browser-meta.json` | 浏览器原型导入、持久化校验、导出日志 |
| `stage-a-v2-01-imported.png`、`stage-a-v2-02-after-reload.png`、`stage-a-v2-03-exported.png` | 原型界面截图 |
| `stage-a-v2-trace.zip`、`fixture-run.log`、`desktop-verify-v2.log` | 浏览器 trace 与桌面端生成/校验日志 |
| `stage-a-desktop-fixture.zip`、`stage-a-v2-browser-export.zip` | 测试样本与浏览器导出包（含虚构数据） |

**B. 上一版最终 UI 往返实测（2026-12-28 23:31，真实 Chromium + 隔离后端）**

- 驱动与证据：`runtime/browser-desktop-roundtrip.mjs` 在真实 Chromium 与隔离桌面后端（`RF_DATA_DIR`）下操作最终浏览器 UI；`verify_desktop_roundtrip.py` 用桌面 2.6.6 导入并核对落盘数据。
- 导入与切换：浏览器导入 Stage A 的桌面 format 7 嵌套整包（预览：2 个数据集——主数据 57 条/3 个附件、示例第二数据集 2 条/0 个附件；全局模型配置 2 条、服务配置 1 段；我的资料显示已填写 99 个字段），作为新数据集导入（导入后共 3 个数据集，当前仍为初始空白主数据）；随后切到导入根数据集 `主数据 (2)`。
- 新增与导出：在 `主数据 (2)` 新增岗位“浏览器新增岗位”（岗位 3 → 4），导出 `browser-export-after-stage-a.zip`：170,963 字节、format 7、`type=dataset`、`api_key_included=false`、13 个成员；根库 jobs=4、`user_files` 3 项，并附带 `main` 与 `44d1864db4924633` 两个随包数据集；根 manifest 与全局模型配置均不含 Key。
- 桌面导入结果：HTTP 200；落盘 4 个岗位（含“浏览器新增岗位”）、16 条资料条目、3 个附件 SHA-256 与源包一致（`all_asset_hashes_match=true`）；`mail_credential` 0 行，邮箱账户状态为 `reauth_required`；`llm_api_keys_empty=true`、合成密钥残留扫描 `residual_secret_leaks=[]`；`desktop_import_success=true`、`all_expected_jobs_present=true`。
- 证据（`runtime/browser-verification-20261228-2320/`）：`browser-roundtrip-report.json`、`desktop-roundtrip-verification.json`、`verify_desktop_roundtrip.py`、`browser-export-after-stage-a.zip`、`roundtrip-01-stage-a-imported.png`、`roundtrip-02-stage-a-jobs.png`、`roundtrip-03-browser-job-added.png`、`roundtrip-04-exported.png`。
- 说明：导出包的 3 份数据集是默认新建导入与初始空白数据集的预期结果；桌面导入后根数据集名称由桌面端导入时填写（本次为 `Browser Stage A Roundtrip`），随包数据集保留原名称。

> 定义边界：Stage A 用独立原型页面（`prototype-dist/stage-a-prototype.html`）验证**导入/持久化/导出/桌面导入**内核链路；上一版最终 UI 同一链路已由上方 B 与 §9.3 的 E2E 实测覆盖。本轮只改界面/布局/共享组件与主题，未改数据内核、导入导出或备份格式，上述往返证据继续有效；本轮线上实测见 §9.3 与最终交付报告。

## 9. 往返测试方法（维护者）

### 9.1 自动化单元（实测）

测试落点：`frontend/src/browser/core/**/*.test.ts`（Vitest；SQLite 用 `@vitest-environment node`，IndexedDB 用 `fake-indexeddb`）。已落盘文件与覆盖：

- `core/errors.test.ts`、`core/storage.test.ts`：错误码映射、配额错误、`navigator.storage.persist` 成功/拒绝/抛错、`estimate` 与不支持分支。
- `core/database.persistence.test.ts`：`main` 空库初始化、自动保存与重开、IndexedDB 写入失败/配额失败时回滚到最后持久化字节、`saveStatus=error`、重试。
- `core/migrations.test.ts`：v1→v2 并留 `data-migration` 恢复点、损坏库迁移失败保留原记录、未来版本拒绝、恢复点恢复为新数据集。
- `core/backup/archive.safety.test.ts`：`..` / 绝对路径 / 反斜杠 / 危险文件名 / 重复成员（大小写、NFC 别名）/ 加密位 / 损坏 ZIP / 成员数与解压上限。
- `core/backup/manifest.validation.test.ts`：format 缺失/未来、`api_key_included` 非布尔、行数不符、附件校验失败、全局段版本非法；fail-closed 且不修改现有数据集。
- `core/backup/assets.globals.validation.test.ts`：全局成员/资产清单与声明计数校验、缺失声明字体、未知成员保留、子包外层资产清单不一致拒绝。
- `core/backup/roundtrip.test.ts`：export → inspect/import → 再导出；extras、globals、未知 manifest 字段与未知成员保留；表计数。
- `core/backup/credentials.test.ts`：模型 Key、邮箱凭据、代理口令、全局配置密钥剥离与残留扫描。
- `core/backup/formats.test.ts`：单包 format 1/7、嵌套 collection 4/5/6/7 的导入矩阵（含 `active_id` 回落）。
- `core/importStore.test.ts`：默认新建不覆盖、集合包全部新建、名称冲突后缀、显式替换仅单包且先建恢复点、失败无半成品、全局成员保守合并、extras 冲突命名空间。
- 版本/凭据/全量往返与真实夹具（`backend/tests/fixtures/backup-formats/`、`frontend/public/browser/empty-v7.db`）结合；不要用生产数据做测试。
- **运行状态（上一版 2026-12-28 22:20 实测，数据内核未改）**：`cd frontend && pnpm exec vitest run src/browser/core/errors.test.ts src/browser/core/storage.test.ts src/browser/core/database.persistence.test.ts src/browser/core/migrations.test.ts src/browser/core/importStore.test.ts src/browser/core/backup/archive.safety.test.ts src/browser/core/backup/credentials.test.ts src/browser/core/backup/formats.test.ts src/browser/core/backup/manifest.validation.test.ts src/browser/core/backup/assets.globals.validation.test.ts src/browser/core/backup/roundtrip.test.ts` → **11 个文件 / 103 项通过 / 0 失败 / 0 跳过**（Vitest 5.0.3，约 24 秒；在修复后的代码上复跑）。期间由测试守住并修复的生产缺陷包括：邮箱凭据列误收集、IDB 事务未 abort、导入侧 globals 残留未扫描、内嵌 dataset `metadata.manifest` 未知字段丢失；均已有自动化用例覆盖。
- **全量单测**：上一版最终结果 **1301 个测试文件全部通过；10390 passed / 1 skipped / 0 failed**（耗时 1619.11s；日志 `runtime/browser-verification-20261228-2320/unit-final2.log`）；`vitest run src/browser` → 51 files / 524 tests passed，仅作历史基线。本轮数据内核/备份/迁移代码未改；本轮已实测：lead-owned 定向单测 27 files / 206 tests、pages-ops 99 tests、pages-library 72 tests、`cjkRatchet` 19 passed / 1 skipped 通过。本轮最终全量单测 `1303 个测试文件全部通过；10402 passed / 1 skipped / 0 failed（耗时 1257.07s；日志 unit-final-clean2.log，代码冻结后独占运行）`、静态检查 `全部通过：format:check、lint（0 errors，128 warnings）、typecheck、桌面 build、build:browser、pnpm audit（无已知漏洞）、结构守卫 17 passed、docs registry/PII`。
- **说明**：浏览器导出不写 `README.txt`（README 只在桌面侧/忽略清单中）；`datasets` 条目省略 `api_key_included`，根 manifest 始终写 `false`；这是当前格式约定，桌面 2.6.6 导入已在 Stage A 原型与上一版最终 UI 往返验证（本轮未改格式）。

### 9.2 手工/端到端往返步骤

1. 在隔离的数据目录启动桌面 2.6.6（不要指向真实数据目录），创建虚构样本：至少 2 个数据集、岗位、简历、资料条目、投递/提醒、面经/题库/复盘、附件 + 自定义字体 + 全局 LLM/服务配置、一个带合成密钥的邮箱账户。
2. 桌面“导出全部数据集”，勾选包含 API Key（用于验证剥离），另存为 `fixture.zip`。
3. 浏览器进入空白工作区，选择该 ZIP，先看预览（数据集数、行数、附件数、凭据剥离计数、警告），再按“导入为新数据集”。
4. 在浏览器内新增/修改一条岗位与一份简历，刷新页面确认已持久化；核对行数、附件哈希、邮箱账户需重授权。
5. 浏览器“导出全量备份”；保存后检查 ZIP：无 API Key/邮箱凭据、格式与清单、行数、未知成员。
6. 在另一个隔离桌面数据目录用 2.6.6“导入备份为新数据集”；核对根表行数差异只包含浏览器内修改、随包数据集一致、附件 SHA-256 一致、`mail_credential` 为 0、`mail_account` 为 `reauth_required`。
7. 重复一次“含未知成员 / 未知 manifest 字段”的样本，确认往返后仍存在；重复一次“替换当前数据集”，确认失败时原数据与恢复点语义正确。

### 9.3 真实浏览器 E2E（实测）

真实构建产物（`dist-browser/`）在 `chromium-desktop` / `firefox-desktop` / `webkit-desktop`（1440×900）与 `android-chrome`（Pixel 7 仿真）/ `iphone-safari`（iPhone 13 仿真）项目下运行（**视口仿真不等于真机**）。配置 `frontend/playwright.browser.config.ts` 通过 `vite preview --mode browser` 在 `127.0.0.1:4174/ResumeForge/` 提供构建产物；需先 `pnpm run build:browser`，再 `pnpm run test:browser`。

- **用例与执行矩阵**：原有 7 个 spec：`frontend/tests/browser/{smoke,profile-jobs,resumes-tracker-interview,materials-search-data,ai,pwa,cross-browser}.spec.ts`；本轮新增 3 个界面 spec：`scrolling.spec.ts`、`navigation-shell.spec.ts`、`home-shared.spec.ts`（共 10 个）。5 项目矩阵——**Chromium 跑全量扩展旅程；Firefox/WebKit/Android/iPhone 跑 `smoke.spec.ts` + `cross-browser.spec.ts` 数据旅程**；本轮新增 3 个 spec 在 `chromium-desktop` 与 `android-chrome` 运行，其余项目按门控跳过。上一版最终 **85 个用例 = 33 passed + 52 skipped + 0 failed**（`e2e-final2.log`，仅作历史基线）；本轮已实测 `scrolling.spec.ts` 6 passed / 6 skipped、`navigation-shell.spec.ts` 4 passed / 4 skipped、`home-shared.spec.ts` 4 passed / 4 skipped；本轮最终全量 E2E `155 用例 = 47 passed / 108 skipped / 0 failed（日志 e2e-final-verified3.log；截图 shots/e2e-final-verified3/ 73 张）`。
- **备份与数据专项**：`materials-search-data.spec.ts` 的 `datasets, backup export, new/replace import, recovery point and rejection without data loss` 覆盖数据集切换、导出全量备份、new/replace 导入、恢复点，以及损坏/未来格式拒绝且不丢数据；同文件还覆盖附件上传/下载/搜索/删除，以及全局搜索、筛选深链与私密资料隐藏。`smoke.spec.ts` 只覆盖启动、首次说明、保留路由/裁剪说明页、重定向、深链硬刷新与移动布局，**不含备份导入导出**；备份由上述 `materials-search-data.spec.ts` 用例负责。本轮只改界面，数据/备份用例与断言未变。
- **其他流程**：`ai.spec.ts` 用 mock OpenAI 覆盖手动流程与直连（无真实 Key，含 401 失败与删除密钥）；`pwa.spec.ts` 覆盖 Service Worker 缓存白名单、离线编辑、重载与完整重启持久化；`profile-jobs.spec.ts`、`resumes-tracker-interview.spec.ts` 覆盖资料/岗位、简历/投递进度/面试流程。
- **专门脚本（上一版实测，数据内核未改）**：PWA 更新保护 `runtime/browser-update-safety.mjs` → `runtime/browser-verification-20261228-2320/update-safety-report.json`（脏数据阻止更新并保留 waiting worker；保存后应用更新、重载、数据保留、banner 消失）。桌面往返 `runtime/browser-desktop-roundtrip.mjs` + `verify_desktop_roundtrip.py` → 同目录 `browser-roundtrip-report.json`、`desktop-roundtrip-verification.json` 与 `roundtrip-01..04-*.png`（详见 §8.2）。
- **证据与截图**：上一版证据在 `runtime/browser-verification-20261228-2320/`（`e2e-final2.log`、`screenshots-final/`、`update-safety-report.json`、往返报告等）；**本轮证据在 `runtime/browser-ui-remediation-20261229-f5d9687d/`**（`shots/baseline/`、`shots/stage1/`、`shots/stage2/`、`shots/stage3-pages/`、`shots/pages-review/`、`shots/e2e-final-verified3/`、`checkpoint.md` 与各日志）。最终对照截图 `screenshots-final-verified4/` + `compare-report.json` 与线上实测 `pages-live/` + `pages-live-report.json` 以最终交付为准。不要混用两个证据目录。
- **已知边界**：以上为真实浏览器/视口仿真与 mock AI 网络；iOS/Android 真机、真实模型 provider/CORS、自动文件备份权限过期、各浏览器打印分页需人工验证。Pages 线上地址保持 <https://magicapple123.github.io/ResumeForge/>；上一版部署 run [52338184891](https://github.com/magicapple123/ResumeForge/actions/runs/52338184891) 与 [52345077654](https://github.com/magicapple123/ResumeForge/actions/runs/52345077654) 是历史记录，不代表本轮界面；本轮部署 run见最终交付报告（`pages-live/pages-live-report.json`）、线上版本 `browser/browser-version.json`（部署后 commit 为本次 main HEAD）、线上实测 `pages-live/pages-live-report.json` 与最终交付报告（部署后实测）（含 format 7 collection/单包导入复核）验证通过。真实回滚演练未执行（runbook 见 Pages 部署文档）；界面更新不改 origin 或用户本地数据。

## 10. 维护清单（改兼容性前先看）

- 桌面 schema / revision / 备份格式变化时：重新生成契约与空库（`backend/.venv/Scripts/python.exe frontend/scripts/generate-browser-contract.py`，Linux/macOS 换对应解释器路径）→ 更新 `empty-v7.db` → 更新 `BACKUP_FORMAT` 与最低桌面版本 → 跑全量往返 → 同步本文、`browser-architecture.md`、`browser-edition.md` 与兼容性测试。
- 改凭据剥离：同时改浏览器 `value` 白名单来源（契约的 `secretAppSettingPrefixes`）与桌面 `services/credentials` registry；新增凭据表/字段必须在两端都进入剥离与残留校验，否则会让“导出取消”闸门失灵。参照 AGENTS.md「备份包与磁盘资产」。
- 改导入/导出形态：保持 fail-closed、保留未知成员/未知字段、先验后写、不写半成品；所有错误码走 `core/errors.ts`，界面只经 `ui/errorText.ts` 映射，不直接显示底层异常字符串。
- 浏览器数据模型升级：递增 `BROWSER_DATA_VERSION`、补迁移与迁移前快照、补“未来版本拒绝”用例；旧版本应用遇到更新数据必须拒绝打开而不是覆盖。
- 不要为了“让包能导入”而放宽 revision/epoch/表集合/行数/附件校验；需要兼容旧桌面数据时，由桌面 2.6.6 完成升级后再导出。