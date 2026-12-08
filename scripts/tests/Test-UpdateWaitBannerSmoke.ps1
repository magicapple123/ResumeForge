# SPDX-License-Identifier: Apache-2.0
<#
.SYNOPSIS
  真实编译并运行"更新等待窗口"探针，验证窗口确实显示、确实置顶。

.DESCRIPTION
  desktop/scripts/test-nsis-update-wait-banner.js 是静态断言：它只能证明脚本里写了
  Banner::show。真正会让用户看不到窗口的回归（Banner 插件在工具链里行为变了、窗口
  不再置顶、/S 下干脆没有窗口）它一个都发现不了——2026-12-06 的预览就是靠手工探针
  才发现"标题与说明被对调"的。

  本脚本把那次手工验证固化成可重复的冒烟：
    1. 用本机（或 electron-builder 缓存里）的 makensis 编译一个只显示等待窗口的探针；
       探针 include 生产宏 desktop/nsis/update-wait-banner.nsh，文案直接从 wizard.nsh
       的 LangString 取，不另抄一份。
    2. 以 `/S --force-run` 运行：断言进程出现可见、置顶、尺寸正常的窗口。
    3. 以普通 `/S` 运行：断言不出现任何可见窗口（手动静默安装保持原样）。
  探针没有安装段，不写文件、不碰注册表、不启动已安装的应用。

.PARAMETER MakensisPath
  显式指定 makensis.exe。默认依次找 $env:RF_MAKENSIS、electron-builder 缓存、
  PATH、NSIS 默认安装目录。

.PARAMETER InstallNsis
  找不到 makensis 时用 choco 安装 NSIS（CI 用；本机通常已有 electron-builder 缓存）。

.PARAMETER TimeoutSeconds
  等待窗口出现的上限，默认 25 秒。
#>
[CmdletBinding()]
param(
  [string]$MakensisPath,
  [switch]$InstallNsis,
  [int]$TimeoutSeconds = 25
)

$ErrorActionPreference = 'Stop'

function Resolve-Makensis {
  param([string]$Explicit)

  if ($Explicit) {
    if (Test-Path -LiteralPath $Explicit) { return $Explicit }
    throw "找不到 makensis：$Explicit"
  }
  if ($env:RF_MAKENSIS -and (Test-Path -LiteralPath $env:RF_MAKENSIS)) {
    return $env:RF_MAKENSIS
  }

  $cacheRoot = Join-Path $env:LOCALAPPDATA 'electron-builder\Cache\nsis'
  if (Test-Path -LiteralPath $cacheRoot) {
    $cached = Get-ChildItem -LiteralPath $cacheRoot -Directory -Filter 'nsis-*' |
      Where-Object { $_.Name -notlike 'nsis-resources-*' } |
      Sort-Object Name -Descending |
      ForEach-Object { Join-Path $_.FullName 'makensis.exe' } |
      Where-Object { Test-Path -LiteralPath $_ } |
      Select-Object -First 1
    if ($cached) { return $cached }
  }

  $onPath = Get-Command makensis -ErrorAction SilentlyContinue
  if ($onPath) { return $onPath.Source }

  $defaults = @(
    (Join-Path ${env:ProgramFiles(x86)} 'NSIS\makensis.exe'),
    (Join-Path $env:ProgramFiles 'NSIS\makensis.exe')
  )
  foreach ($candidate in $defaults) {
    if ($candidate -and (Test-Path -LiteralPath $candidate)) { return $candidate }
  }
  return $null
}

function Read-LangStringPair {
  param([string]$Source, [string]$Key)

  $pattern = '!insertmacro RF_STR ' + [regex]::Escape($Key) + ' \\\r?\n\s*"([^"]+)" \\\r?\n\s*"([^"]+)"'
  $match = [regex]::Match($Source, $pattern)
  if (-not $match.Success) {
    throw "wizard.nsh 里找不到 $Key 的双语 LangString（布局变了？本探针需要同步更新）"
  }
  return @{ Zh = $match.Groups[1].Value; En = $match.Groups[2].Value }
}

function Wait-VisibleWindow {
  param([int]$ProcessId, [int]$TimeoutSeconds)

  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    $handle = [RFUpdateWaitSmokeWin]::FindVisibleWindow([uint32]$ProcessId)
    if ($handle -ne [IntPtr]::Zero) { return $handle }
    Start-Sleep -Milliseconds 150
  }
  return [IntPtr]::Zero
}

# 置顶是"两步": update-wait-banner.nsh 先 Banner::show（窗口此时就已可见），
# 再对拿到的句柄调 SetWindowPos(HWND_TOPMOST)。两步之间有一段窗口"可见但还没
# 置顶"的间隙；CI runner 被抢占时，紧接着采样会正好落在间隙里，于是同一份产物
# 时红时绿（本机与上一次 CI 都是绿的）。这里给置顶一个很短的等待：属性仍然必须
# 真的成立，只是允许它稍后到位——等不到就是真回归，依旧会抛错。
function Wait-TopmostWindow {
  param([IntPtr]$Handle, [int]$TimeoutSeconds = 5)

  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    if ([RFUpdateWaitSmokeWin]::IsTopmost($Handle)) { return $true }
    Start-Sleep -Milliseconds 100
  }
  return [RFUpdateWaitSmokeWin]::IsTopmost($Handle)
}

function Stop-Probe {
  param($Process)

  if ($null -eq $Process) { return }
  try {
    if (-not $Process.HasExited) { Stop-Process -Id $Process.Id -Force -ErrorAction SilentlyContinue }
    $Process.WaitForExit(10000) | Out-Null
  } catch {
    # 探针已经自己退出属于正常路径，退出码由断言决定，不在这里放大。
  }
}

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$modulePath = Join-Path $repoRoot 'desktop\nsis\update-wait-banner.nsh'
$wizardPath = Join-Path $repoRoot 'desktop\nsis\wizard.nsh'
foreach ($required in @($modulePath, $wizardPath)) {
  if (-not (Test-Path -LiteralPath $required)) { throw "缺少源文件：$required" }
}

$nsis = Resolve-Makensis -Explicit $MakensisPath
if (-not $nsis -and $InstallNsis) {
  Write-Output 'makensis not found; installing NSIS via Chocolatey'
  & choco install nsis --no-progress -y
  if ($LASTEXITCODE) { throw "choco install nsis 失败（exit $LASTEXITCODE）" }
  $nsis = Resolve-Makensis -Explicit $MakensisPath
}
if (-not $nsis) {
  throw '找不到 makensis：请安装 NSIS、指定 -MakensisPath，或加 -InstallNsis 让脚本自行安装'
}
Write-Output "makensis: $nsis"

$title = Read-LangStringPair -Source (Get-Content -LiteralPath $wizardPath -Raw -Encoding UTF8) -Key 'RF_UPDATE_WAIT_TITLE'
$message = Read-LangStringPair -Source (Get-Content -LiteralPath $wizardPath -Raw -Encoding UTF8) -Key 'RF_UPDATE_WAIT_MESSAGE'

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class RFUpdateWaitSmokeWin
{
    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowTextW(IntPtr hWnd, StringBuilder text, int maxCount);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] private static extern IntPtr GetWindowLongPtrW(IntPtr hWnd, int index);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

    // Banner 窗口是探针进程唯一的可见顶层窗口（其余 IME / MSCTF 窗口均不可见）。
    public static IntPtr FindVisibleWindow(uint processId)
    {
        IntPtr found = IntPtr.Zero;
        EnumWindows((hWnd, _) =>
        {
            uint owner;
            GetWindowThreadProcessId(hWnd, out owner);
            if (owner != processId || !IsWindowVisible(hWnd)) { return true; }

            RECT rect;
            if (!GetWindowRect(hWnd, out rect)) { return true; }
            if (rect.Right - rect.Left <= 0 || rect.Bottom - rect.Top <= 0) { return true; }

            found = hWnd;
            return false;
        }, IntPtr.Zero);
        return found;
    }

    public static string GetTitle(IntPtr hWnd)
    {
        StringBuilder text = new StringBuilder(512);
        GetWindowTextW(hWnd, text, text.Capacity);
        return text.ToString();
    }

    public static bool IsTopmost(IntPtr hWnd)
    {
        long style = GetWindowLongPtrW(hWnd, -20).ToInt64(); // GWL_EXSTYLE
        return (style & 0x8L) != 0;                          // WS_EX_TOPMOST
    }

    public static int GetWidth(IntPtr hWnd)
    {
        RECT rect;
        GetWindowRect(hWnd, out rect);
        return rect.Right - rect.Left;
    }

    public static int GetHeight(IntPtr hWnd)
    {
        RECT rect;
        GetWindowRect(hWnd, out rect);
        return rect.Bottom - rect.Top;
    }
}
'@

$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('rf-update-wait-smoke-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$probeExe = $null
$probe = $null
$silentProbe = $null

try {
  New-Item -ItemType Directory -Path $tempRoot | Out-Null

  $probeSource = @'
Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
Name "RF Update Wait Smoke"
OutFile "rf-update-wait-smoke.exe"
RequestExecutionLevel user
Var RFSilent
!macro RF_LOG MSG
!macroend
!include "__MODULE__"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "SimpChinese"
LangString RF_UPDATE_WAIT_TITLE ${LANG_ENGLISH} "__TITLE_EN__"
LangString RF_UPDATE_WAIT_MESSAGE ${LANG_ENGLISH} "__MESSAGE_EN__"
LangString RF_UPDATE_WAIT_TITLE ${LANG_SIMPCHINESE} "__TITLE_ZH__"
LangString RF_UPDATE_WAIT_MESSAGE ${LANG_SIMPCHINESE} "__MESSAGE_ZH__"
Section
  Sleep 12000
  !insertmacro RF_UPDATE_WAIT_HIDE
  Sleep 800
SectionEnd
Function .onInit
  StrCpy $RFSilent "0"
  ${If} ${Silent}
    StrCpy $RFSilent "1"
  ${EndIf}
  !insertmacro RF_UPDATE_WAIT_SHOW
FunctionEnd
'@

  $probeSource = $probeSource.Replace('__MODULE__', $modulePath)
  $probeSource = $probeSource.Replace('__TITLE_EN__', $title.En)
  $probeSource = $probeSource.Replace('__MESSAGE_EN__', $message.En)
  $probeSource = $probeSource.Replace('__TITLE_ZH__', $title.Zh)
  $probeSource = $probeSource.Replace('__MESSAGE_ZH__', $message.Zh)

  $probePath = Join-Path $tempRoot 'probe.nsi'
  [System.IO.File]::WriteAllText($probePath, $probeSource, (New-Object System.Text.UTF8Encoding($true)))

  Push-Location $tempRoot
  try {
    & $nsis /INPUTCHARSET UTF8 /V2 'probe.nsi' | Out-Null
    $compileExit = $LASTEXITCODE
  } finally {
    Pop-Location
  }
  if ($compileExit) { throw "makensis 编译探针失败（exit $compileExit）" }

  $probeExe = Join-Path $tempRoot 'rf-update-wait-smoke.exe'
  if (-not (Test-Path -LiteralPath $probeExe)) { throw '探针没有产出 exe' }

  # 1) 应用内自动更新：必须出现可见、置顶的等待窗口。
  $probe = Start-Process -FilePath $probeExe -ArgumentList '/S', '--force-run' -PassThru
  $handle = Wait-VisibleWindow -ProcessId $probe.Id -TimeoutSeconds $TimeoutSeconds
  if ($handle -eq [IntPtr]::Zero) {
    throw '自动更新路径没有出现等待窗口（Banner::show 没有生效或窗口不可见）'
  }

  $caption = [RFUpdateWaitSmokeWin]::GetTitle($handle)
  $width = [RFUpdateWaitSmokeWin]::GetWidth($handle)
  $height = [RFUpdateWaitSmokeWin]::GetHeight($handle)
  # 置顶由 nsh 在窗口显示之后单独设置，见 Wait-TopmostWindow 的注释。
  $topmost = Wait-TopmostWindow -Handle $handle

  if (-not $topmost) { throw '等待窗口存在，但没有 WS_EX_TOPMOST（会被其它窗口盖住）' }
  if ($width -lt 150 -or $height -lt 40) { throw "等待窗口尺寸异常：${width}x${height}" }

  $known = @($title.Zh, $title.En, $message.Zh, $message.En)
  # 窗口标题由 Banner 插件决定，不同 NSIS 版本可能取主行或说明行；这里只做提示，
  # 真正的文案与参数顺序由 test-nsis-update-wait-banner.js 的静态断言钉住。
  if ([string]::IsNullOrWhiteSpace($caption) -or $known -notcontains $caption) {
    Write-Output "NOTE: unexpected caption '$caption' (window itself is fine)"
  }

  Write-Output "PASS automatic update: ${width}x${height}, topmost=True, caption='$caption'"
  Stop-Probe -Process $probe
  $probe = $null

  # 2) 普通静默安装：不得出现等待窗口。
  $silentProbe = Start-Process -FilePath $probeExe -ArgumentList '/S' -PassThru
  Start-Sleep -Seconds 4
  $silentHandle = [RFUpdateWaitSmokeWin]::FindVisibleWindow([uint32]$silentProbe.Id)
  if ($silentHandle -ne [IntPtr]::Zero) {
    throw '普通 /S 安装出现了等待窗口：手动静默安装必须保持无窗口'
  }
  Write-Output 'PASS manual silent install: no window'
  Stop-Probe -Process $silentProbe
  $silentProbe = $null

  Write-Output 'Update wait window smoke passed.'
  exit 0
} catch {
  Write-Output ("FAIL: " + $_.Exception.Message)
  exit 1
} finally {
  Stop-Probe -Process $probe
  Stop-Probe -Process $silentProbe
  if (Test-Path -LiteralPath $tempRoot) {
    Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}
