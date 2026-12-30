# 简历通轻量版（浏览器版）数据兼容与迁移规则

> 面向维护者与需要跨端搬运数据的用户。轻量版（ResumeForge Lite）与桌面版 2.6.6 的数据库 schema 同构，但数据策略是**单库、单向**：浏览器只维护一份「主数据」，可以导出全量备份并交给桌面版导入；浏览器内的恢复只有「用轻量版备份覆盖当前库」一种方式，**不能**导入桌面版备份、不能新建/切换数据集、没有恢复点与自动备份。本文的格式、表结构与错误码以 `frontend/src/browser/core/` 与 `backend/app/services/data_backup/` 的实际实现为准；界面文案以 `browserV3Lite*.ts` 为准。
>
> 相关文档：[架构与接口约定](browser-architecture.md) · [功能矩阵](browser-feature-matrix.md) · [使用指南与数据风险](browser-edition.md) · [Pages 部署](browser-pages-deployment.md) · [升级与数据安全](upgrading.md)

## 1. 一句话规则

| 项目 | 当前值 | 说明 |
| --- | --- | --- |
| 兼容的桌面版本 | 2.6.6 | 轻量版导出的包由桌面 2.6.6 验证可导入 |
| 备份格式（最高） | 7 | 写包时按内容分级为 7 / 6 / 5 / 2 / 1，不写 3 |
| schema epoch | 2 | 没有 `app_schema_epoch` 表的 1.x 库一律拒绝 |
| 数据库 revision | `0042_job_queue_only` | 浏览器只接受这一个 revision，不做桌面 schema 迁移 |
| 浏览器数据模型版本 | 2（`BROWSER_DATA_VERSION`） | 与桌面 schema 无关；v1 记录升级前会尝试写迁移前快照 |
| IndexedDB | `resumeforge-browser` / v1 | 9 个 object store；业务数据在 SQLite 字节里 |
| 空工作区模板 | `public/browser/empty-v7.db`（构建产物 `browser/empty-v7.db`） | 由后端契约生成的空库：96 张应用表 + `alembic_version` + FTS5 影子表 |
| 轻量版导出形态 | **单库单包**（`type:"dataset"`，一个 `resume_forge.db`） | 带 `source_edition:"lite"`、`source_contract:1`、`api_key_included:false` |
| 轻量版导出用途 | 备份 + 迁移到桌面版 | 桌面 2.6.6「导入备份」作为新数据集导入 |
| 轻量版恢复来源 | **仅** `source_edition:"lite"` 的单库包 | 只做整库覆盖；不提供「新建数据集」「合并」「替换某一份数据集」等选项 |
| 校验器支持的导入格式 | 单包 1–7；嵌套整包 4–7 | 校验与解析代码与桌面格式同源，供拒绝时给出准确原因与后端测试复用；轻量版界面只放行 Lite 单库包 |
| 凭据 | 一律剥离 | 导出与导入校验都清空模型 API Key、搜索/语音 Key、代理口令、邮箱授权凭据并扫描残留 |

记忆口诀：**桌面 2.6.6 能读当前 revision 的库；浏览器只认 0042，导出的单库包桌面 2.6.6 能读；桌面导出的包不能在浏览器恢复。**

## 2. 兼容矩阵

| 包 | 校验器识别 | 轻量版界面（覆盖恢复） | 说明 |
| --- | --- | --- | --- |
| 轻量版导出（`source_edition:"lite"`，`source_contract:1`，单库单包） | 支持 | **接受** | 正常往返：导出 → 覆盖恢复 |
| 轻量版导出但含额外随包数据集（旧版本遗留的多数据集记录） | 识别为单包多库（`datasetCount > 1`） | 拒绝：「只能恢复单份轻量版备份」 | 见 §9 遗留说明 |
| 桌面 2.6.6 导出的单库包或嵌套整包（无 `source_edition`） | 识别为 `sourceEdition:"desktop"` | 拒绝：「这是桌面版导出的备份，浏览器轻量版不能恢复。请在桌面版中恢复，或使用轻量版导出的备份文件。」 | 轻量版不做桌面备份导入 |
| `source_edition` 是其它值 | 识别为 `unknown` | 拒绝：「无法确认这份备份来自浏览器轻量版，已停止恢复。」 | fail-closed |
| `source_edition:"lite"` 但 `source_contract` 不是 1 | 校验抛 `backup.unsupportedVersion` | 拒绝（版本不支持） | 未来协议版本 |
| 带 API Key 的包（format 3 或 `api_key_included:true`） | 校验通过但强制剥离 | 非 Lite 来源的包仍拒绝；Lite 包本就不含 Key | 剥离计数在预览里如实展示 |
| 1.x 备份（无 `app_schema_epoch`）、桌面旧 revision（如 0041）、未来 revision/epoch | 抛 `backup.unsupportedSchema` / `backup.invalidManifest` | 拒绝：「备份文件无效或已损坏」或具体校验错误 | 浏览器不跑桌面 Alembic 迁移；旧 2.x 先用桌面 2.6.6 打开并重新导出 |
| 未来格式（format > 7、全局段版本不认识） | 抛 `backup.unsupportedVersion` | 拒绝 | 提示来自更新版本 |
| 嵌套过深（子包内再套 collection 或子包夹带全局成员） | 抛 `backup.unsupportedCollection` | 拒绝 | 外层只允许 `datasets/<id>.zip` |
| 损坏、被篡改、缺数据库、行数或附件不符、不安全路径、重复成员、加密、ZIP64、超限 | 拒绝 | 「备份文件无效或已损坏」 | 校验失败不改动当前数据 |
| 桌面自动备份的裸 `.db` 快照 | 不支持 | 拒绝 | 只接受带 `manifest.json` 的 ZIP |
| 轻量版导出包 → 桌面 2.6.6 导入 | 支持 | — | 已在台账验收中实测（§8.3） |

最低版本提示：`minimumDesktopVersion(format)` 给出 format 7 → **2.6.6**、format 1–6 → **2.0.0**；旧 revision/结构不支持时 `requiredVersion` 指向 2.6.6、`expectedRevision` 指向 `0042_job_queue_only`。

## 3. 校验流水线（先验后写，全程在内存）

`inspectBrowserBackup(bytes)` 只在内存里解析 ZIP 与 SQLite，不把内容解压到磁盘、不触碰当前库。`platform.backup.inspect()` 在解析**之前**先读取当前库的代际令牌与附件修订号，作为 `restoreToken` 随预览返回。

### 3.1 ZIP 预检（`core/backup/archive.ts`）

- 只读中央目录预检再交给 JSZip；启用 CRC32 校验并按中央目录声明的大小复核成员。
- 上限（来自 `generated/desktopContract.json`）：成员数 `20,000`，累计解压/读取字节 `4 GiB`；清单大小受契约限制。
- 拒绝：ZIP64、多卷、加密成员、空路径、绝对路径、盘符、反斜杠、`..`/`.` 段、控制字符、Windows 设备名、超长名字（>255 字节）、尾随空格/点。
- 重复成员按 NFC + 小写归一后判重（防 Unicode/大小写别名覆盖）；成员名要求严格 UTF-8。
- 错误归并为 `backup.invalidArchive` / `backup.unsafePath` / `backup.limitExceeded`。

### 3.2 清单与形态（`manifest.ts`、`single.ts`、`inspect.ts`）

- `manifest.json` 必须是对象；`type` 为 `dataset` 或 `collection`；`format` 为 1–7 整数；`api_key_included` 必须是布尔（单包必需；collection 外层可省、子包必须声明）。
- `tables` 为非负整数计数；`alembic_revision` 若存在必须与库内一致；`exported_at` 解析为预览的「备份创建时间」。
- `source_edition` 缺失视为 `desktop`；`"lite"` 要求 `source_contract === 1`；其它值视为 `unknown`。
- 未知清单字段保留（`manifestExtrasOf()`），未知顶层字段、子包条目字段、`datasets/<id>.json` 未知字段都在重导出时写回。
- 未知 ZIP 成员（未在 `asset_manifest` 声明、未登记的 `fonts/*` 等）作为 extras 保存；重导出冲突时改用 `browser-extras/<scope>/<path>` 或 `browser-extras/<scope>/<时间戳>-<name>`。
- 已知段 fail-closed：`asset_manifest.manifest_version` 必须为 1；`global_assets.version`、`global_services.version` 必须为 1；未知资产小节字段直接拒绝。
- 单包：根 `resume_forge.db` 必需；同包其余数据集在 `datasets/<id>.db` 与 `datasets/<id>.json`；根资产在包根资产目录，其余数据集在 `datasets/<id>/<category>/`。
- collection（桌面多数据集导出）：外层 `datasets[]` 每项必须指向 `datasets/<id>.zip`（`id` 为 `main` 或 16 位小写十六进制），逐份核对 `sha256`（缺失给警告 `collection_without_sha256`）、`size_bytes`、外层 `tables`、`asset_manifest`、`alembic_revision`；子包不得再含全局成员。

### 3.3 数据库校验（`validateDb.ts`、`sqlite.ts`、`contract.ts`）

1. 用官方 SQLite WASM（启用 FTS5）载入；桌面快照若为 WAL，先在内存副本里把文件头第 18/19 字节的 WAL 版本归一为 rollback，其余字节不动。
2. `PRAGMA integrity_check` 必须 `ok`，否则 `backup.integrity`。
3. 必须有 `app_schema_epoch` 且恰为 `2`。
4. `alembic_version.version_num` 必须恰为 `0042_job_queue_only`，且与清单声明的 revision 一致。
5. 契约的 96 张应用表必须全部存在；出现契约外的表（`sqlite_*`、`knowledge_fts*`、`search_fts_*` 影子表与 `alembic_version` 除外）即拒绝。
6. 行数：清单 `tables` 的每张表与库内 `COUNT(*)` 逐表比对，不一致 `backup.rowMismatch`。
7. 附件：清单声明的每个附件必须在包内存在且大小、SHA-256 一致；清单已有 `missing`/`mismatched` 警告即整包拒绝（`backup.assetMismatch`）。

> 比对的是**剥离前的原始行数**；凭据剥离只清空密钥、删除邮箱凭据行、更新邮箱账户状态，不改变业务表行数。

## 4. 凭据剥离规则（浏览器与桌面同源）

实现：`core/backup/{sanitize,export,validateDb}.ts`。规则对导出与导入校验同样生效，导出后还做残留扫描。

| 位置 | 处理 |
| --- | --- |
| `llm_config_record.api_key` | 全部置空 |
| `app_setting` 裸密钥前缀行 | 删除（契约 `secretAppSettingPrefixes`：搜索/语音等 Key） |
| `app_setting` 的 `llm_config` JSON | 保留结构，`api_key` 置空；JSON 损坏则删行 |
| `mail_credential` | 整表删除（与任何开关无关） |
| `mail_account` | 状态改为 `reauth_required`，其余信息保留 |
| `global_llm.json` | 各 profile 的 `api_key` 与 `config.api_key` 置空 |
| `global_services.json` | 联网搜索各 key、`network.proxy_password`、`asr_profiles`/`embedding_profiles` 的 key 置空 |
| 浏览器 AI 密钥 | 在 IndexedDB `secrets`，从不进入 SQLite、备份包、日志或 Service Worker 缓存 |

- 残留校验前先收集「真实密钥」，跳过空值、`********` 开头的掩码/引用与短于 8 字符的值，按实际内容匹配。
- 数据库剥离用 `PRAGMA secure_delete = ON` + 更新/删除 + `VACUUM`；导出前扫描数据库字节与全局 JSON，发现残留即 `backup.secretResidual` 中止导出。
- 导入校验同样在剥离后扫描；包里带 Key 时预览如实展示剥离计数，但恢复不出可用的 Key。
- 轻量版界面不展示邮箱账户，但恢复后的库里邮箱账户仍是 `reauth_required`；回桌面版后需重新授权。

## 5. 写入语义：覆盖当前库（唯一模式）

实现：`platform/backupService.ts` 的 `restoreOverwrite()` → `core/importOverwrite.ts` 的 `overwriteActiveFromPrepared()`；界面是 `v3/pages/settings/LiteRestoreModal.tsx`。

### 5.1 流程与约束

1. 用户在弹窗里选文件 → `inspect(bytes)` 做只读完整校验，返回 `BackupPreview` 与 `restoreToken`（`{generation, assetRevision}`，取自解析开始前的当前库）。同一文件被快速重选时只认最后一次选择的结果。
2. 预览必须满足：`shape === "single"` 且 `datasetCount === 1`；`sourceEdition === "lite"`。否则禁用确认并显示对应原因。
3. 用户必须勾选确认；点击「覆盖当前数据」后先检查 `quota - usage` 是否容得下备份字节数，不够则提示「可用存储空间不足，未执行恢复。」。
4. `restoreOverwrite(bytes, fileName, token)` 会**再次完整校验**并再次要求单库且 `lite` 来源，然后进入 `overwriteActiveFromPrepared()`。
5. 单个 IndexedDB `readwrite` 事务覆盖 `datasets / assets / extras / globals / prefs`：
   - 读 `prefs` 里的 `dbGeneration.<id>` 与 `assetRevision.<id>`，与传入的 `token` 比对；不一致（另一标签页在预览后保存过数据或改过附件）立即抛 `storage.concurrentWrite`，事务中止，旧数据原封不动。
   - 通过后清掉旧库的全部附件、extras 与全局成员记录，写入备份里的库、附件（新 key = `activeId\0category\0name`）、全局成员、extras，并以新代际令牌保存数据集记录（保留原 `activeId` 与名称，`browserSchemaVersion` 置为当前值）。
6. 成功后 `db.reload()` 重新载入新库，刷新界面并显示恢复的记录数与附件数；失败则界面提示「恢复失败，原有数据保持完整。」。

### 5.2 明确不存在的东西

- 不创建第二个数据集；不创建恢复点或任何隐藏快照（源码注释与测试均明确「never creates a second dataset or a hidden recovery point」）。
- 不支持「作为新数据集导入」「合并导入」「只替换某一份数据集」；core 里旧的 `importStore.ts`（`mode:"new"|"replace"`）与 `DatasetStore.remove()/restoreRecoveryPoint()` 只被遗留单测引用，Lite 界面不调用。
- 不支持先自动备份再恢复；需要保留当前数据时由用户在弹窗里点「先导出当前数据」。

### 5.3 数据集与偏好

- `DatasetStore.init()` 永远优先加载 `main` 记录（没有时才看活动指针或第一条），因此 Lite 升级后仍落在同一份库上；旧版本遗留的其它数据集记录不被加载、不被展示、不被删除。
- 浏览器偏好（如 `onboardingAcknowledgedAt`、AI 配置、同意记录、`lite.backupReminder`）在覆盖恢复时保持；数据库内的 AI 历史（`app_setting` 的 `browser.ai.history`）随备份一起被替换。

## 6. 浏览器本地数据的版本迁移

实现：`core/migrations.ts`、`core/datasetStoreSupport.ts`、`core/datasetStore.ts`。

- 每条数据集记录带 `browserSchemaVersion`，当前为 **2**；缺省或旧值按 v1 处理。
- 启动时 `migrateAll()` 逐条检查：版本高于当前 → `storage.futureVersion` 拒绝打开（避免旧代码写坏新数据）；等于当前 → 跳过；低于当前 → 先 `buildSnapshot()` 把迁移前快照写入 `recovery`，再用当前桌面契约重新校验库（epoch/revision/表集合）、执行凭据剥离、补齐派生字段（来源、时间、revision、backupFormat、byteSize、assetCount 等）。
- 迁移失败抛 `storage.migrationFailed`，原记录与迁移前快照留在库里；这是**浏览器数据模型版本迁移**，不是桌面 schema 迁移：旧桌面 revision 的库不能靠它升上来。
- 轻量版界面不提供恢复点的查看/恢复/删除；`recovery` store 里可能留有迁移快照或旧版本自动备份留下的「上一代备份」记录，清站点数据会一并清除。

## 7. 失败与恢复

| 场景 | 行为 | 用户该做什么 |
| --- | --- | --- |
| 选了桌面版备份 | 预览标出来源为桌面版，禁用确认并提示回桌面版恢复 | 仅用轻量版导出的备份 |
| 来源标记不认识 / 来源版本不匹配 | 禁用确认并提示无法确认来源 | 重新从轻量版导出 |
| 多数据集包 / 嵌套整包 | 提示只能恢复单份轻量版备份 | 换用轻量版导出的单库备份 |
| ZIP 不安全 / 重复成员 / 加密 / 超限 / 清单非法 / 数据库损坏 / 行数或附件不符 | 抛出对应错误，界面提示「备份文件无效或已损坏」或具体映射文案，不写入 | 重新导出；不要手工改 ZIP |
| 可用空间不足 | 不进入写入，提示「可用存储空间不足，未执行恢复。」 | 腾出空间或先清理不需要的数据 |
| 预览后其它标签页保存过数据 | 事务中止，提示「其他页面已经修改了数据，已停止恢复，当前数据保持不变。请重新选择备份并确认。」 | 重新选文件、看新预览、重新确认 |
| 写入失败（IndexedDB 异常 / 配额） | 事务中止，原数据保持完整，提示「恢复失败，原有数据保持完整。」 | 先导出备份；检查空间/权限后重试 |
| 导出前发现缺失/校验不符的附件 | 导出仍可完成，但清单带缺失/不符警告、结果 `incomplete:true` | 不要当作完整备份；回桌面版补齐 |
| 导出发现凭据残留 | 中止导出（`backup.secretResidual`），不产出包 | 保留现场并反馈维护者 |
| 自动保存失败 | 本次修改回滚到最后一次持久化字节，页头显示保存失败 | 先导出备份；检查空间/权限后重试 |
| 本地数据版本高于应用 | `storage.futureVersion` 拒绝打开 | 更新/回到创建它的浏览器版；不要清站点数据 |

## 8. 导出格式与桌面导入

实现：`core/backup/export.ts`、`platform/backupService.ts`、界面 `LiteSections.DataSection / ReminderSection`。

### 8.1 包结构

轻量版导出是**一个单库单包**（`type:"dataset"`、`api_key_included:false`、`source_edition:"lite"`、`source_contract:1`）：

```text
manifest.json
resume_forge.db                  # 当前库（唯一的活动数据集）
<资产目录>/…                     # 附件（按 ASSET_CATEGORIES，如有）
global_llm.json                  # 有全局模型配置时
global_assets.json + fonts/…     # 有自定义字体时
global_services.json             # 有服务配置时
<未知成员>                        # 原样保留；冲突时写入 browser-extras/
```

- `manifest.json` 字段：`format`、`app`、`app_version`（2.6.6）、`source_edition`、`source_contract`、`alembic_revision`（`0042_job_queue_only`）、`exported_at`、`tables`、`api_key_included:false`、`type:"dataset"`、`asset_manifest`、`uncovered:[]`、`uncovered_count:0`，以及保留的未知字段、按需的 `global_llm`/`global_assets`/`global_services` 摘要；若存在额外数据集（见 §9），还会写 `datasets` 条目与 `datasets/<id>.db`。
- 格式分级：有 `global_services.json` → 7；否则有字体/`global_assets.json` → 6；否则有 `global_llm.json` → 5；否则多数据集 → 2；否则 1。**不写 3**。
- `asset_manifest` 逐项记录 `name`/`size_bytes`/`sha256` 与缺失/不符警告；导出前对资产字节重算 SHA-256，与 IndexedDB 记录不符即中止。
- 默认文件名 `resumeforge-browser-backup-<UTC 时间戳>.zip`；导出结果含字节 SHA-256、大小、各数据集行数/表计数/资产清单与凭据剥离计数。
- 备份历史（`backupHistory`）只存元数据，不存包字节，不随备份导出。
- 数据库 `app_setting` 里的 `browser.ai.history` 随库导出，是备份中的敏感内容（见 [browser-ai.md](browser-ai.md)）。

### 8.2 桌面 2.6.6 导入

桌面侧走与「导入备份」相同的链路（`POST /api/settings/datasets/import`）。桌面把 Lite 包识别为新数据集导入：根库即主数据集，`source_edition`/`source_contract` 是桌面忽略的未知键。不会恢复任何 Key，邮箱账户为 `reauth_required`。

### 8.3 证据

- **Lite → 桌面（本轮台账验收）**：用轻量版真实导出的富数据备份（`evidence/lite-to-desktop-import.json` 指向的 `backup/lite/lite-rich-backup.zip`）在隔离数据目录的桌面 2.6.6 导入成功：3 个岗位（含两个同名不同公司的岗位）、2 份简历、1 条资料、1 个题库（按 `job_id` 关联且扩展字段保留）、1 次面试会话及消息、1 条复盘、1 条匹配分析、1 条任务记录、1 条常用表达、1 个附件记录；附件落盘 SHA-256 与包内一致。证据在交付台账（本仓库外），此处只记结论与检查项。
- **旧版多数据集往返（历史基线，格式规则未变）**：此前版本用桌面 format 7 嵌套整包导入浏览器再导出，由桌面 2.6.6 导入并核对行数/附件 SHA-256/凭据剥离；该流程涉及的「作为新数据集导入」「替换当前数据集」界面与恢复点已从轻量版移除，仅作为格式兼容性的历史证据（`runtime/` 下旧报告不随仓库发布）。
- 需要重新复核时按 §8.2 与「维护清单」在隔离数据目录重跑，不要拿真实用户数据做样本。

## 9. 已知遗留与边界（升级自旧版本的用户）

轻量版与旧版浏览器预览版共用同一个 IndexedDB（`resumeforge-browser`）与 origin，因此旧版本可能留下以下痕迹：

- **旧的多数据集记录**：`datasets` store 里除 `main` 外的记录不再加载，也不会被界面删除。导出实现（`buildOnly()`）按 `store.listDatasets()` 遍历所有记录，**这些遗留记录会被一并写进导出包**（作为 `datasets/<id>.db` 随包数据集），使导出变成多数据集单包——此时轻量版自己的覆盖恢复会因 `datasetCount !== 1` 而拒绝该包，但桌面 2.6.6 仍能导入。若用户只剩这类包，可回桌面版导入；这是当前实现的已知边界，修复方向是导出只包含活动库，需代码改动并在同步守卫中登记。
- **旧自动备份偏好**：`core/autoBackup.ts` 仍被装配进平台对象以保持端口类型，但轻量版启动时**不调用** `initialize()`，也不在备份成功后通知它，因此旧版本留下的自动备份偏好与文件句柄不会继续在后台写文件或生成 `recovery` 记录。轻量版没有入口开启、修改或停用它。
- **`recovery` / `handles` store 的旧记录**：界面不读取也不清理，清站点数据时一并清除。
- **旧界面文案包**：`zh-CN.*`/`en-US.*`（非 v3）命名空间仍随构建打包，只被旧的 `features/**` 页面引用；那些页面不在路由里。

## 10. 维护清单（改兼容性前先看）

- 桌面 schema / revision / 备份格式变化时：重新生成契约与空库（`generate-browser-contract.py`）→ 更新 `BACKUP_FORMAT` 与最低桌面版本 → 跑 core 往返与 `test_browser_lite_sync.py` → 同步本文、[browser-architecture.md](browser-architecture.md)、[browser-edition.md](browser-edition.md)。
- 改凭据剥离：同时改浏览器白名单来源（契约 `secretAppSettingPrefixes`）与桌面 `services/credentials` registry；新增凭据表/字段两端都要进入剥离与残留校验。
- 改导入/导出形态：保持 fail-closed、保留未知成员/未知字段、先验后写、不写半成品；错误码走 `core/errors.ts`，界面经 `ui/errorText.ts` 映射。
- 浏览器数据模型升级：递增 `BROWSER_DATA_VERSION`、补迁移与迁移前快照逻辑、补「未来版本拒绝」用例；旧版本遇到更新数据必须拒绝打开。
- 不要为了「让包能导入」放宽 revision/epoch/表集合/行数/附件校验，也不要放松 Lite 来源与单库约束；需要兼容旧桌面数据时由桌面 2.6.6 升级后重新导出。
