# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param(
    [ValidateRange(1024, 65535)]
    [int]$BackendPort = 8005,
    [ValidateRange(1024, 65535)]
    [int]$FrontendPort = 5173,
    # RF-09 方案 A：auto = 有 dist 走后端同源（不起 Node），没有退回 dev；
    # dev = 强制 Vite；production = dist 必须在，缺失直接报错。
    # backend\.env 里的 FRONTEND_MODE 是可选覆盖，命令行参数优先。
    [ValidateSet("auto", "dev", "production")]
    [string]$FrontendMode = "auto",
    [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"

# Set UTF-8 mode before any Python child process starts. pip 24.x decodes a
# BOM-less requirements file with the locale codec (cp936 on Chinese Windows),
# so without this the first-run install of backend\requirements.runtime.lock.txt
# (the production lock the launcher installs from, 40 hashed pins) aborts with
# UnicodeDecodeError. venv creation, pip and the backend all inherit it.
$env:PYTHONUTF8 = "1"

# Windows PowerShell renders a progress bar per chunk on large downloads, which
# slows them down and scribbles over the launcher output.
$ProgressPreference = "SilentlyContinue"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$BackendDirectory = Join-Path $ProjectRoot "backend"
$FrontendDirectory = Join-Path $ProjectRoot "frontend"
$RuntimeDirectory = Join-Path $ProjectRoot "runtime"
$BackendUrl = "http://127.0.0.1:$BackendPort"
$FrontendUrl = "http://127.0.0.1:$FrontendPort"
$BackendPidPath = Join-Path $RuntimeDirectory "backend.json"
$FrontendPidPath = Join-Path $RuntimeDirectory "frontend.json"
$PythonBootstrapVersion = "3.12.10"
$PythonBootstrapUrl = "https://www.python.org/ftp/python/3.12.10/python-3.12.10-amd64.exe"
$PythonBootstrapSha256 = "67b5635e80ea51072b87941312d00ec8927c4db9ba18938f7ad2d27b328b95fb"

# Supported interpreter window. The pins in backend\requirements.txt have no
# wheels for Python 3.14 (pydantic-core 2.33.1 publishes cp314 wheels only from
# 2.35.0), so accepting a newer interpreter means a source build that cannot
# succeed without a Rust toolchain. Keep the window here, not scattered.
# The probe is generated from these two values so the message, the discovery
# order and the venv check cannot drift apart.
$MinimumPythonVersion = [Version]"3.11"
$MaximumPythonVersion = [Version]"3.13"
$PythonVersionProbe = 'import sys; raise SystemExit(0 if ({0}, {1}) <= sys.version_info[:2] <= ({2}, {3}) else 1)' -f `
    $MinimumPythonVersion.Major, $MinimumPythonVersion.Minor, `
    $MaximumPythonVersion.Major, $MaximumPythonVersion.Minor

# Selector order for the py launcher: 3.12 first because that is the version
# this launcher installs itself and the only one the Windows CI job tests.
$PythonSupportedSelectors = @("-3.12", "-3.13", "-3.11")

# First run runs the migrations inside startup, and antivirus scanning a
# brand-new .venv or node_modules is slow on a cold machine.
$BackendStartTimeoutSeconds = 90
$FrontendStartTimeoutSeconds = 120

$MinimumNodeVersion = [Version]"20.19.0"
$NodeBootstrapVersion = "24.19.0"
$NodeBootstrapX64Url = "https://nodejs.org/dist/v24.19.0/node-v24.19.0-win-x64.zip"
$NodeBootstrapX64Sha256 = "57f71ab3652e797d84acddc79c81cc9ff1c6ddb2a1974cdb83f00fee9bff4c73"
$NodeBootstrapArm64Url = "https://nodejs.org/dist/v24.19.0/node-v24.19.0-win-arm64.zip"
$NodeBootstrapArm64Sha256 = "8502f4a50b458d4cc38ed8f2001556c2cd239d464920f74017926ccb1e1c157f"
# Domestic mirrors of the official dist tree, tried before nodejs.org because
# that host is frequently unreachable from China. Every candidate is verified
# against the SHA-256 above, which is a constant in this repo and not fetched
# from the mirror, so a mirror cannot substitute content.
$NodeBootstrapMirrorBaseUrls = @(
    "https://mirrors.huaweicloud.com/nodejs",
    "https://cdn.npmmirror.com/binaries/node",
    "https://mirrors.cloud.tencent.com/nodejs-release"
)
$NodeDownloadAttemptTimeoutSeconds = 600
$NodeDownloadTotalBudgetSeconds = 1800
$NodeToolsDirectory = Join-Path $RuntimeDirectory "tools"

# Dot-source the focused modules so existing callers can still discover the
# same helper functions when they load this launcher script.
. (Join-Path $PSScriptRoot "ResumeForge.Common.ps1")
. (Join-Path $PSScriptRoot "ResumeForge.Python.ps1")
. (Join-Path $PSScriptRoot "ResumeForge.Node.ps1")
. (Join-Path $PSScriptRoot "ResumeForge.Process.ps1")
. (Join-Path $PSScriptRoot "ResumeForge.FrontendBuild.ps1")

# Catch at the top level so a failure reads as one clean paragraph instead of a
# PowerShell error record (which prints the script path, a character offset and
# a copy of the offending source line before the actual message). start.cmd
# pauses on a non-zero exit, so the user can read all of it.
try {
    # frontend-mode 的解析顺序：命令行 -FrontendMode > backend\.env 的 FRONTEND_MODE
    # > 默认 auto。显式传了参数就不要让 .env 反过来覆盖它。
    if (-not $PSBoundParameters.ContainsKey("FrontendMode")) {
        $envFrontendMode = Get-FrontendModeFromEnv -Path (Join-Path $BackendDirectory ".env")
        if ($null -ne $envFrontendMode) {
            $FrontendMode = $envFrontendMode
        }
    }
    $UseStaticFrontend = Resolve-FrontendMode -Mode $FrontendMode -FrontendDirectory $FrontendDirectory
    if ($UseStaticFrontend) {
        # 决定走后端同源静态之后、启动服务之前，先把产物与源码的版本对齐：
        # dist 落后（本机实测 2.4.0 vs 源码 2.4.1）时页面会一直显示旧版本，而后端
        # 的配对检查只记 ERROR。用户已决定自动重建；构建失败就报错退出，不静默
        # 展示旧版本。版本匹配时不重复构建。
        Sync-StaticFrontendBuild -FrontendDirectory $FrontendDirectory -BackendDirectory $BackendDirectory
    }
    Start-ResumeForge
}
catch {
    Write-Host ""
    Write-Host "启动失败。" -ForegroundColor Red
    Write-Host ""
    # 曾经出现过"启动失败。"后面什么都没有：原生命令的 stderr 被当成终止错误时，
    # 异常 Message 可能是空串（进度条那条记录只剩回车）。空消息对用户等于零信息，
    # 所以退回异常类型 + 日志位置，至少给出一条能查的线索。
    $reason = $_.Exception.Message
    if ([string]::IsNullOrWhiteSpace($reason)) {
        $reason = "没有可读的错误信息（$($_.Exception.GetType().Name)）。后端日志：runtime\backend.stderr.log"
    }
    Write-Host $reason
    Write-Host ""
    Write-Host "已停止，没有启动任何服务。" -ForegroundColor Yellow
    Write-Host "按上面的步骤处理后，关掉这个窗口重新双击 start.cmd 即可。" -ForegroundColor Yellow
    Write-Host "如果上面的办法都不行，请把这段内容截图发到项目的 GitHub Issues。" -ForegroundColor Yellow
    exit 1
}
