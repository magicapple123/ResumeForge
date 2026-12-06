# 升级与数据安全

ResumeForge 是本地单用户应用。代码、Python/Node 依赖和本地业务数据分开管理：Git 只跟踪代码和配置示例，用户数据库位于 `backend/data/`，不会被正常的 `git pull` 覆盖。

## 怎样算一次安全的升级

不论哪种安装方式，都要满足三条：**代码换成新的、依赖跟着装、`data/` 与 `.env` 原地不动**。

升级前先关闭正在运行的后端和前端进程。在项目目录双击 `update.cmd`（Windows）、`update.command`（macOS），
或在终端执行 `bash update.sh`（Linux），会自动完成前两条：Git 检出走 `git pull --ff-only` + 依赖同步，
压缩包安装的目录则下载最新源码并覆盖程序文件，
`backend/data/`、`backend/.env`、`runtime/`、`backend/.venv/`、`frontend/node_modules/` 一律保持原样。
先预览而不改文件：Windows 用 `powershell -File scripts\Update-ResumeForge.ps1 -DryRun`，
macOS 用 `bash scripts/macos/update.sh --dry-run`，Linux 用 `bash scripts/linux/update.sh --check`。

数据库结构由 Alembic 在下次启动时自动升级，升级前会在 `backend/data/backups/` 留一份快照。
应用内 **设置 → 更新与帮助 → 软件更新** 在**所有平台**都能检查有没有新版本，并显示这一版的更新说明与
发布页链接；**应用内覆盖安装目前只支持 Windows**——Windows 可以在应用内下载并查看进度，选择后台下载，
下载完成后确认「重启并安装」原地覆盖程序并自动重启。macOS / Linux 请按各自启动器的更新脚本或手动下载
新包：macOS 用 `update.command`、Linux 用 `update.sh`（同样是"下载新包 → 只覆盖程序文件"，
`data/` 与 `.env` 原地不动）。

更新包会按**当前平台**挑选：发行版挂了 `ResumeForge-<版本>-windows.zip`、`-macos.zip`、`-linux.zip`
三个平台包和一个通用 `-all.zip`（含全部启动器），各平台取自己的那份，认不出平台时才回落到 `-all.zip`。
dmg / AppImage / `Setup.exe` 是给手动安装用的，应用内更新链路不碰它们。下载完还会核对发布时一并上传的
`.sha256`——两者对不上就停下，不会拿一个可能被截断的包去覆盖程序文件。

**更新成没成，看"现在跑的是哪个版本"，不是看它有没有打印"完成"。** 更新器会把这次安装的经过写进
`runtime/update.log`，把结果（进行中 / 成功 / 失败 + 原因）写进 `runtime/update-status.json`；
下次打开界面时会如实告诉你结果，失败还会指出日志位置。失败最常见的原因是依赖同步那一步被文件占用
拦住（应用没关干净、或杀毒软件占着 `node_modules`）：**双击 `stop.cmd` 关掉应用，再跑一次更新**即可。
无论更新在哪一步失败，`backend/data/` 与 `.env` 都不会被改动。

Windows 更新器在覆盖程序文件之前会给用户数据拍一份快照，放在 `backend/data/pre-update/<时间戳>/`。2.0 起里面除旧的 `*.db` 兜底拷贝外，还有一份由 `backend/scripts/create_user_data_snapshot.py` 生成的完整 zip（与「导出全部数据集」同格式：数据库 + 附件 + 字体 + 全局模型配置），并且已经过归档校验确认能恢复；快照失败会直接中止更新，不会继续覆盖程序文件。**跨 major 升级**的那一份目录名是 `pre-major-<时间戳>`，不会被后续轮转清理；普通快照保留最近 3 份。

## 升级到含「语义检索」的版本（macOS 14 / 本地 + 远程 provider）

这个版本把**可选**的语义检索（RAG）接成了产品能力，并因此调整了 macOS 兼容性声明；升级流程本身不变，没有数据库迁移。

### macOS 13 不再获得官方支持

- 官方支持的地板从 **macOS 13 抬到 macOS 14**：macOS 13 及更早版本上的应用可能仍能启动，但**不再测试、不再提供官方支持**；遇到问题请先升级系统。
- 原因：本地语义检索的隔离运行时 onnxruntime 1.31.1 只发布 `macosx_14_0_arm64`（以及 Windows / Linux 的 wheel），**没有 macOS x86_64 wheel**。因此 **Intel Mac 可以运行应用本身**（dmg 仍出 x64 / arm64 两份，启动链不做版本闸门），但**不能使用本地语义检索**，只能用远程 provider。
- 升级不会因此改动任何用户数据；`start.command` / `start.cmd` 等启动链没有新增版本闸门。
- **Intel（x64）安装包自 2.5.0 起恢复发布**：2.4.x 期间停发 `x64.dmg` 的根因是 PDF 读侧带进的 `cryptography`（50.x 没有 Intel macOS wheel），2.5.0 把逐字几何改由 PDFium 提供后那条依赖整条移除。**本地语义检索仍不可用**，但那是 onnxruntime 没有 macOS x86_64 wheel 的独立限制，与安装包无关。

### 语义检索默认关闭，旧配置无需迁移

**默认关闭、旧配置无需迁移**：升级后语义检索保持关闭，生成行为与升级前完全一致；没有任何数据迁移或必填配置。启用入口只有设置页：启用本地或远程 provider 即等于启用语义检索，不需要改 `.env`；`RAG_RETRIEVAL_ENABLED` 保留为开发 / 评测总闸。

想启用：**设置 →「AI 模型」→「语义检索」**，二选一：

- **本地模型**：点「下载本地模型」（首次约 110–126MB：打包模型约 74.6MB + 运行时按平台约 35–51MB，均为资产清单里的 zip 传输体积；校验 sha256 后解压到数据目录下的 `rag-model/` 与 `rag-runtime/`，解压后模型 + 运行时合计约 237–280MB；仅首次需要联网），完成后点「启用本地模型」，之后本机编码。设置页显示本机平台的实际值。
- **远程服务**：选「服务商」预设或「自定义」，填 OpenAI 兼容的「接口地址」+ 模型名 +「API 密钥」，首次按地址弹「隐私确认」，点「测试连接」自动探测维度，通过后点「启用远程检索」（0 下载，任何 64 位平台可用）。

失败、断网、Key 失效、校验不符都会自动回退关键词检索，不影响生成。详见[使用指南](user-guide.md)的「语义检索」一节。

### 备份、安装包与回滚

**备份与安装包体积**：备份包不会变大——权重与运行时登记为运行期可重建资源（`RUNTIME_ONLY`），不进备份；`global_settings.json`（含语义检索配置与按机加密保存的密钥）本来就不在备份成员里，所以密钥也不会随备份走。安装包同样不会变大——权重与运行时都按需下载，不随任何安装包 / 发布压缩包分发。升级前导出的旧备份照常导入；只用远程的用户不产生任何下载。

**怎么回退**：
  1. 设置页「语义检索」点「关闭语义检索」即回到关键词检索；要清远程配置就点「清除密钥」（清除后立即停用，后端不再向该地址发请求）。
  2. 想连本地文件一起清掉：关闭应用后删除数据目录下的 `rag-model/` 与 `rag-runtime/` 两个目录，重新打开会回到「未下载」，没有残留告警。
  3. 回到旧版本代码：语义检索没有数据库表 / 迁移，旧版本不认识这些配置只会忽略；删掉两个下载目录即可，不需要降级数据库；历史版本的备份兼容规则见下一节。

## 从 1.x 到 2.0：整包归档 + 全新库

**2.0 不从 1.x 数据库原地升级，也不做数据回填。** 从 1.0.x（迁移 head `0046_search_fts`，46 张应用表）升到 2.0 时，应用首次启动会按下面的顺序处理：

1. **判定**：读库里的 `app_schema_epoch` 表——没有这张表、但库里有业务表，就判定为 pre-2.0 库。
2. **整包归档**：按「导出全部数据集」的同一套逻辑把数据打成一个 zip（数据库快照 + 按引用收集的附件 + 字体 + 全局模型配置），写到数据目录下的 `legacy-archive/<时间戳>/package/`。
3. **校验归档**：确认 zip 能完整读出、包内活动库 `PRAGMA quick_check` 通过；任一步失败都会中止启动，原库一个字节不动。
4. **移走旧库**：把 `resume_forge.db`（含 `-wal` / `-shm`）、数据集指针 `active.json` 与 `datasets/` 移到同一归档目录下的 `files/`；`user_files/`、`referral_images/`、`fonts/` 等留在原地。
5. **建空库并迁移**：新建空的 2.0 数据库，跑 2.0 基线迁移。**1.0 系列只提示、没有搬数据**，2.0 从空白资料库开始。

归档目录长这样（`<数据目录>` 在控制台流程是 `backend/data/`，桌面安装版是 `%APPDATA%\ResumeForge\data`）：

```
<数据目录>/legacy-archive/<时间戳>/
├─ ARCHIVE-README.txt     # 这份归档的说明与回滚步骤
├─ package/               # 导出时生成的整包 zip（与「导出全部数据集」同格式）
└─ files/                 # 从原数据目录移走的旧库与数据集文件
   ├─ resume_forge.db
   ├─ datasets/
   └─ active.json（存在时）
```

**怎么回滚（回到 1.0.2）**：先退出程序，把 2.0 新建的 `resume_forge.db` 改名留档；再把归档目录 `files/` 下的内容**搬回数据目录原位**（`resume_forge.db` 放回数据目录根、`datasets/` 与 `active.json` 放回原位），然后用 1.0.2 的代码与依赖启动。`package/` 里的 zip 是兜底副本，不要删。

**1.x 的备份包 2.0 不导入。** 在 2.0 里导入 1.x 时期导出的备份包会直接被拒绝，并提示用 ResumeForge 1.0.2 打开、导回后继续在 1.0.2 里使用——这是有意为之：2.0 使用全新的资料库，不把 1.x 数据搬进新库。

**开发 / 自用想同时保留 1.x 与 2.0 的数据**：用两份代码副本（双 clone），各自用 `RF_DATA_DIR` 指到不同数据目录，互不覆盖；不要反复在同一份 `backend/data/` 上切换版本。归档目录也跟随 `RF_DATA_DIR`（`$RF_DATA_DIR/legacy-archive/`）。

## 推荐升级流程（Git 安装）

如果想全程手动执行，按下面的步骤来：

### Windows PowerShell

```powershell
Set-Location "C:\path\to\ResumeForge"
cd backend
$env:PYTHONUTF8 = "1"
.venv\Scripts\python.exe scripts\backup_database.py
cd ..
git status
git pull --ff-only

cd backend
.venv\Scripts\python.exe -m pip install -r requirements.txt
cd ..\frontend
pnpm install --frozen-lockfile
```

### macOS / Linux

```bash
cd ~/ResumeForge/backend
export PYTHONUTF8=1
.venv/bin/python scripts/backup_database.py
cd ..
git status
git pull --ff-only

cd backend
.venv/bin/python -m pip install -r requirements.txt
cd ../frontend
pnpm install --frozen-lockfile
```

依赖安装完成后，Windows 用户可在项目根目录双击 `start.cmd`、macOS 用户双击 `start.command`，Linux 用户在项目根目录执行 `bash start.sh`（先 `chmod +x start.sh` 也可以 `./start.sh`），它会启动前后端并自动打开页面。需要关闭服务时双击 `stop.cmd` / `stop.command`，或执行 `bash stop.sh`。停止时优先按启动记录（PID、命令行与启动时刻签名三者对得上才动手）；**没有启动记录时**（实例被别的窗口/脚本直接拉起、记录被清理等）会按「监听端口 + 启动命令特征 + 健康检查自报 ResumeForge」识别当前实例再停，所以不会再出现「双击 stop 没反应、端口仍被占」的情况；身份对不上的进程一律不碰。

一键启动器默认使用后端端口 8005，页面地址就是它（发布包自带 `frontend/dist`，由后端同源提供，运行期不需要 Node）；只有显式以 dev 模式启动（`--frontend-mode dev`，Windows 为 `-FrontendMode dev`）时才需要前端端口 5173。若端口冲突，Windows 用 `-BackendPort`（`start.cmd -BackendPort 8010`，参数用空格分隔），macOS 用 `--backend-port`（`bash scripts/macos/start.sh --backend-port 8010`），Linux 用 `bash start.sh --backend-port 8010`。手动启动示例中的后端端口 8000 是开发默认值，与一键启动器互不冲突。

**Windows 启动器发现静态产物版本落后时会先自动重建。** 决定「后端同源提供页面」之前，它读 `frontend/package.json`、`backend/app/config.py` 与 `frontend/dist/version.json`：三者版本一致就直接用现有产物、不重复构建；`version.json` 缺失、损坏或版本落后时先跑一次 `pnpm run build`（只在 `node_modules` 缺失时才先 `pnpm install --frozen-lockfile`），构建成功且新标记与源码版本一致才继续启动。**这一步会临时需要 Node.js**，虽然发布包平时运行期不需要它。两个源码版本不相等、或构建失败时会明确报错并停下，不会用旧产物继续启动——那会让页头一直显示过期版本。macOS / Linux 启动器目前仍只看 `frontend/dist` 是否存在，不会自动重建；版本不一致时请手动在 `frontend` 目录执行 `pnpm run build`。

启动器会在 `frontend/` 目录执行 `pnpm install --frozen-lockfile`，因此从资源管理器双击启动时不会因为当前工作目录不同而误报找不到锁文件。**没有**"锁文件缺失就退回普通 install"的兜底：缺少 `pnpm-lock.yaml` 时它会直接失败（那个兜底会重新生成 `package-lock.json`，让两套锁文件互相矛盾）。pnpm 不是 Node 的随附组件，所以启动器优先用 Node 自带的 `corepack pnpm`——它按 `package.json` 的 `packageManager` 取到 12.21.0 并缓存，**首次调用需要联网**；只有找不到 corepack 时才用 PATH 上的 pnpm。

首次创建环境时，启动器会探测现有 **Python 3.11 – 3.13** 和 Node.js 20.19.0+/npm，满足要求时直接复用（装了好几个受支持版本时优先用 3.12）。缺少 Python 时优先通过 Windows `winget` 进行用户级静默安装，再回退到固定版本且校验 SHA-256 的 Python 官方 x64 安装器；缺少 Node.js/npm 时同样先使用 `winget`，再回退到校验过的 Node.js 官方 x64/ARM64 便携 ZIP（先试国内镜像，再回官方源，**两者都做 SHA-256 校验**），并解压到 `runtime/tools/`。自动准备需要网络，不会触碰数据库或 `.env`；如果 winget、网络、系统架构或权限不满足条件，启动器会停止并给出手动安装指引。升级代码时 `runtime/` 不受正常 `git pull` 影响；即使便携 Node 目录被手动删除，下次启动也只会重新准备运行时，不影响业务数据。

**只装了 Python 3.14 的电脑会被当成"没有可用 Python"**：锁定的后端依赖（尤其是 `pydantic-core==2.33.1`）还没有 cp314 轮子，装的时候会退化成源码编译并失败。启动器会明确提示版本窗口，然后走自动准备装一个 3.12；已有的 3.14 不受影响。若 `.venv` 是早前用超出窗口的解释器建的，启动时会把它移到 `runtime/venv-unsupported-<时间戳>/` 后重建，而不是反复用同一个坏环境失败。

**macOS 侧的自动准备与 Windows 不同，这是有意的**：macOS 没有 `winget`，而 python.org 的 `.pkg` 安装器**必须用 `sudo`**——一个"双击就能用"的启动器不该在最开头弹管理员授权。所以 macOS 上缺少运行时会直接下载**便携版**并解压进 `runtime/tools/`：Python 用 python-build-standalone 的 `install_only` 包，Node.js 用官方 darwin 压缩包。两者都**先试国内镜像、官方放最后**（`nodejs.org` 在国内经常连不上），但**每个候选都必须通过仓库里钉死的 SHA-256**——摘要常量在仓库里，不来自镜像，所以镜像只能"慢或旧"，不能替换内容。同样地，它**不写 `/usr/local`、不碰 Homebrew / nvm、不需要管理员密码**，删掉项目目录就等于卸载干净。

**Linux 侧同样走便携版，但多一道预检**：Linux 没有 `winget`，而发行版自带的 Python 常缺 `venv` / `ensurepip`（Debian/Ubuntu 把它们拆成了独立的 `python3-venv` 包），直接建虚拟环境会失败。所以 Linux 启动器先探测系统解释器、**实测 `venv` 与 `ensurepip` 真的可用**，可用就直接复用；不可用时提示一句 `sudo apt install python3-venv`（Fedora 系为 `sudo dnf install python3`），然后回落到 python-build-standalone 的 `install_only_stripped` 包（x86_64 约 34MB、aarch64 约 29MB，比默认包小三分之二）。摘要常量同样钉在仓库里，镜像只能"帮你搬"不能替换内容。Linux 上运行期不需要 Node：发布包自带 `frontend/dist`，页面由后端同源提供。

开发与排错时（Windows / macOS / Linux 都一样）仍可分别启动后端与前端，并确认健康检查正常：

```powershell
# 终端 1（Windows）
cd backend
$env:PYTHONUTF8 = "1"
.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000

# 终端 2
cd frontend
pnpm run dev
```

macOS/Linux 将后端 Python 路径替换为 `.venv/bin/python`；前端命令不变。

`git pull --ff-only` 如果发现你改过本地代码会停止，而不会自动覆盖修改；先保存或处理本地改动，再重新执行。不要使用 `git clean -fdx` 清理项目，否则会删除被忽略的数据库和 `.env`。

## 数据迁移与回滚

- 后端启动时会自动执行 `backend/migrations/` 中尚未应用的 Alembic migration。
- **Windows 安装版（NSIS）升级不丢用户数据。** 最早发布的安装版把数据写在安装目录的 `resources/payload/backend/data` 里，而 NSIS 原地升级会先执行旧版卸载器、把安装目录整体删除——1.0.0 的安装器因此会在触碰旧版本之前先把这份数据复制并逐文件校验（应用还在运行、或复制校验失败会中止安装并保留旧数据原样），装完再交回应用，由首次启动的迁移弹窗确认后搬进 `%APPDATA%\ResumeForge\data`（迁移前自动备份在 `%APPDATA%\ResumeForge\backups\pre-migration-<时间戳>\`）。浏览器登录态目录同样随数据目录走，不再落在安装目录里。
- 检测到已有数据且存在待迁移版本时，程序会先在 `backend/data/backups/` 创建一致性 SQLite 备份。
- **【1.x 历史】从 `v0.18.0`（迁移 head `0038`）升到 1.0.x 共有 8 个新迁移（`0039`～`0046`）**，这是 1.x 内部的事实，**不是 2.0 的现状**：新增表、列或派生索引，并包含明确的数据规范化。`0042` 会把岗位备注中的来源行搬到 `origin_source` 列，再从备注移除该行；这是保留信息的迁移，不能描述为“既有内容字节不变”。FTS 派生索引按业务表重建。回滚应使用升级前完整备份和匹配的旧版本代码。**2.0 起这些 revision 都不再存在**，见下一条。
- **1.0.x → 2.0 不原地迁移。** 2.0 的迁移链只剩一条 2.0 基线，`0046` 之后的任何历史 revision 都不再存在；从 1.0.x 升级时首次启动会整包归档旧数据目录后建空库（见「从 1.x 到 2.0：整包归档 + 全新库」），**不搬数据、不回填**。回退请使用归档目录的 `files/` 与匹配的 1.0.2 代码，不要把 2.0 库直接交给旧版本启动。
- 页面启动时会确认当前数据集身份；切换数据集或重启后端后，旧标签页的写入会收到 409。先保留草稿，再刷新并重新打开记录，不要反复提交旧表单。使用脚本时可以先读 `GET /api/dataset-scope`，再用 `X-Dataset-Scope` 绑定读写；应用浏览器客户端强制采用此保护。
- 备份恢复新增 `MAX_BACKUP_UNCOMPRESSED_MB`（默认 4096 MB）解压预算、成员数及清单大小上限。严格恢复默认拒绝附件缺失、哈希错误、冲突或发布失败；仅 `allow_partial_assets=true` 可跳过附件问题，不能跳过数据库结构或行数校验。
- **【1.x 历史】**迁移链前段（`0003`～`0006`）同样只做补列/加表：为旧岗位补充空的“其他信息”、旧简历收藏状态初始化为未收藏、新增助手会话与消息表、新增置顶/收藏字段且不重建会话父表；不改写原有岗位、资料、简历正文或助手消息。2.0 已把这些结构直接折进基线 `0001_baseline_v2`，这些 revision 不再单独存在。
- 自动备份不是替代品；升级前仍应把**整个数据目录**复制到项目目录之外（不只是主库）：主库 `backend/data/resume_forge.db`、同目录的 `user_files/`（"我的文件"副本）、`referral_images/`（内推备注图）、`datasets/`（其余数据集）与 `backups/`（自动备份）。只拷主库会丢失附件与其它数据集。`.env` 同样要留一份，并对备份设置访问权限。
- `backend/data/backups/` **不会自动清理**：迁移前的自动备份和「数据备份与恢复」里恢复前的自动备份都写在这个目录，每个文件都是一份完整的数据库副本。长期使用会持续累积，确认不再需要回滚后建议手动删除较早的文件。
- 升级启动失败时，先停止服务，保留错误日志；不要删除原数据库。可从升级前备份恢复数据库，再检出上一个稳定版本启动。

不要为了切回旧代码直接运行上述 revision 的 `downgrade`：降级 `0005` 会删除助手会话历史，降级 `0004` 会删除简历收藏状态，降级 `0003` 会删除岗位“其他信息”。需要保留这些数据时，应停止服务并恢复升级前备份，再检出匹配的旧版本代码。

示例回滚步骤（请把路径换成自己的备份文件）：

```powershell
$backup = "backend\data\backups\resume_forge-YYYYMMDD-HHMMSS-ffffff.db"
Copy-Item $backup backend\data\resume_forge.db -Force
git checkout <previous-stable-tag-or-commit>  # 例如已发布的 v0.1.0 标签或对应提交
```

将占位符替换为你要回滚到的实际稳定标签或提交；发布新版本时应为稳定版本创建 Git 标签（形如 `v0.3.0`）。版本号与 CHANGELOG 可以交给 `scripts/bump_version.py` 处理：它按自上一个 `v*` 标签以来的提交类型判定幅度，同步更新后端配置、前端 `package.json` 与 lockfile、README 与 CHANGELOG，但**不会替你提交或打标签**，改完会打印需要手动执行的命令。如果数据库已经执行了不可逆的迁移，必须先阅读对应 revision 的降级说明；不要把新版本数据库直接交给旧版本使用。

改用回滚也可以走应用内：在 **设置 → 数据与存储 → 数据集** 里把之前导出的备份包导入为一份新数据集（只新增、
不覆盖当前数据），确认内容无误后再切换过去。切换时会对该数据集补跑建表/补列/Alembic 迁移，
所以导入一份来自旧版本的数据集也能正常使用（**仅限同一个 major 内**；1.x 的包在 2.0 会被直接拒收，
见「从 1.x 到 2.0：整包归档 + 全新库」）。注意备份包记录着导出时的 Alembic revision，
**旧版本无法导入新版本导出的备份**，会明确拒绝并提示先升级应用。

设置页的「最大输出 Token」在新版本中可以用 `0` 表示“不限制”，但旧版本会把 `0` 判定为非法值并把整份模型配置（含 Base URL、模型名称和 API Key）重置为默认值。回退到旧版本之前，请先在设置页把该字段改回 256 以上的具体数值。这一项不涉及数据库结构变更。

## 使用压缩包更新

如果不使用 Git，可以直接运行 `update.cmd`（Windows）或 `update.command`（macOS）：它会下载最新源码并覆盖程序文件，同时保留 `backend/data/` 与 `backend/.env`（`-DryRun` / `--dry-run` 可先看它准备做什么）。

也可以手工处理：先退出程序并备份 `backend/data/` 和 `backend/.env`，再把新版本解压到新的目录。安装新版本依赖后，将旧目录的 `backend/data/` 和 `backend/.env` 复制到新目录；不要覆盖新版本的代码文件，也不要把数据库提交到公开仓库。

**同 major 内**导出的数据集备份可以直接在新版本导入：导入时会把备份里的数据库升级到当前版本再校验。**1.x 的备份包 2.0 不导入**——包内库没有 `app_schema_epoch`，会被直接拒收并提示用 ResumeForge 1.0.2 打开；来自更高版本的备份同样提示先升级应用。

解压后如果启动失败，控制台会打印 `runtime/backend.stderr.log` 的最后几行。**「安装包不完整，后端无法启动：缺少 backend/...」表示这份压缩包少了文件**（手工打包时漏掉目录是最常见的原因），重新下载完整压缩包即可，不必在本机排查代码或环境。务必重新下载，不要从旧目录复制缺失文件凑齐：内容可能属于另一个版本，对照不上。

## 打包发行包（维护者）

`scripts/Build-Release.ps1` 是唯一推荐的出包方式：

```powershell
# 发布时要出四个包（all / windows / macos / linux，各带一份 .sha256）
.\scripts\Build-Release.ps1 -Ref v0.16.0                       # 全平台 → ResumeForge-0.16.0-all.zip
.\scripts\Build-Release.ps1 -Ref v0.16.0 -Platform windows     # 官网 Windows 按钮
.\scripts\Build-Release.ps1 -Ref v0.16.0 -Platform macos       # 官网 macOS 按钮
.\scripts\Build-Release.ps1 -Ref v0.16.0 -Platform linux       # 官网 Linux 按钮
# 打包当前提交（本地试验）；输出目录默认是 <项目>\dist
.\scripts\Build-Release.ps1 -OutputDirectory D:\tmp
```

**想顺带打包桌面安装版**：加 `-IncludeDesktop`（只支持 `-Ref HEAD` 与 `-Platform all` / `windows`），
脚本会先跑 `scripts/Build-Desktop.ps1 -Target win` 产出 NSIS 安装器，再注入压缩包的
`desktop/ResumeForge-Setup-<版本>.exe` 条目并纳入必需清单校验——解压便携包的用户不用再去
单独的下载页就能跑安装版。默认**关**：普通包保持"纯源码 + 启动器"，旧版应用内更新器解析的
正是这个形态。前提：`desktop/node_modules` 已安装（在 `desktop/` 下跑过 `pnpm install`）；
`desktop/package.json` 的版本号必须与 `backend/app/config.py` 一致，否则直接报错。
macOS 桌面目标（dmg）仍未接线——electron-builder 的 mac 包需要真 Mac，依旧是有 Mac 实机
之后的独立事项。`Test-Build-Release.ps1` 通过 `-DesktopSetupPath` 钩子（仅测试用）在 CI 上
验证整条注入 + 校验链路。

四个包都要挂到 GitHub Release 上。**全平台包不是可选项**：已经装在 0.14.2 及更早版本上的
用户，应用内更新跑的是他们本机那份旧代码，它按文件名排序取第一个 `.zip`——只有
`ResumeForge-<版本>-all.zip` 排在 `-linux.zip` / `-macos.zip` / `-windows.zip` 前面（`a` < `l` < `m` < `w`）。
少了它，那些用户点「重启并安装」必然下到 macOS 包、必然报「更新包缺少 start.cmd」。
`Test-Build-Release.ps1` 把这条名字钉成了断言。

它用 `git archive` 从指定的 ref 生成 `ResumeForge-<版本>-<平台>.zip`（顶层是一个同名文件夹），所以：

- **不会漏文件**：压缩包内容就是该 ref 跟踪的文件全集，`git ls-files` 里有什么就有什么。手工压缩最容易漏掉 `backend/app/data/`（内置技能词典），那种包在别的电脑上必然起不来。
- **不会夹带私人数据**：`backend/data/`（数据库与迁移前备份）、`backend/.env`、`runtime/`、`node_modules/`、各种缓存都被 `.gitignore` 排除，因此不进包。`.env.example` 是例外，它本就要随包发送。
- **写完后自检**：脚本会重新打开压缩包，逐个确认必需文件在、必需目录非空、禁止路径不在，并检查 `start.cmd` 保持 CRLF 行尾。任何一项不过就**删除该压缩包并报错**，不会留下一个半成品。
- **同一个包也要能在 Mac 上开箱即用**，所以自检里还有三条针对 macOS 的断言：`start.command` / `stop.command` / `update.command` 与 `scripts/macos/**` 必须**存在**、里面的行尾必须是 **LF**（CRLF 会让内核把解释器读成 `/bin/bash^M`，macOS 以 `bad interpreter` 启动失败，而这在 Windows 上完全看不出来）、三个 `*.command` 必须在压缩包条目里带**可执行位**（Finder 双击靠它，而 Mac 用户手上只有这个 zip）。
- 工作区有未提交改动时会给出警告：压缩包内容是该 ref 的提交状态，不包含未提交的改动。**这条对新增文件的改动尤其要紧**——新增的必需文件在提交之前不可能出现在 `HEAD` 的压缩包里，所以加完文件要先提交再出包。

出包后请把 zip 与校验和挂到 GitHub Releases（每个发布都必须带附件：应用内更新按发布资产找包与 `.sha256`，缺任一个都会静默不提示更新），而不要用聊天工具零散发文件，否则用户拿到的版本无从核对。Windows 安装包（`ResumeForge-Setup-<版本>.exe`＋sidecar）由 `scripts/Build-Desktop.ps1 -Target win` 产出并自动写出同格式的校验和，两个文件一起挂。CI 在 Windows 上运行 `scripts/tests/Test-Build-Release.ps1`：它会真的打一次包，并断言压缩包包含的文件与 `git ls-tree -r HEAD` 完全一致、必需文件齐备、禁止路径没有泄漏、`.cmd` 保持 CRLF、macOS 入口脚本存在且是 LF 与可执行、以及出包清单与后端 `app/preflight.py` 的运行时清单一致。macOS 侧另有一组 CI 作业（`macos-launcher-guards` / `macos-runtimes` / `macos-end-to-end`）在真 Mac 上跑启动链的守卫测试、真下载一遍便携版运行时校验摘要、以及从干净检出走一次完整启动。macOS 桌面安装包（dmg）自 v1.0.1 起由 `.github/workflows/release-assets.yml` 在 CI 上构建（构建入口 `scripts/build-desktop-mac.sh`，流程与坑见 `docs/mac-build-handoff.md`）。Windows 侧对应的是 `windows-end-to-end`：从干净检出走完整启动链，并在浏览器那一步之前真的取一次前端入口模块（"端口活着但页面一片空白"只有它捕得到）。

## 保留哪些文件

升级时需要保留：

- 整个 `backend/data/`：`resume_forge.db`、`datasets/`、`user_files/`、`referral_images/`、`backups/`（只保留主库会丢附件、其它数据集与自动备份）；桌面安装版对应 `%APPDATA%\ResumeForge\data`；
- `backend/.env`（如果修改过服务端配置）；
- 个人导出的简历和外部备份文件。

不需要也不应复制：

- `backend/.venv/`、`frontend/node_modules/` 和 `frontend/dist/`；
- 测试缓存、日志和临时文件。

依赖版本变化后重新执行安装命令，比复制旧虚拟环境更可靠。
