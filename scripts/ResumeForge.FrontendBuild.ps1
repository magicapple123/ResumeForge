# SPDX-License-Identifier: Apache-2.0
<#
前端静态产物（frontend\dist）与源码版本的一致性守卫。

背景（2026-12-04）：start.cmd 默认 -FrontendMode auto，只要 dist\index.html 在，
就让后端同源提供页面，从不重建。于是"源码已经 2.4.1、dist 还是 2.4.0"的机器
会一直显示旧版本——页头版本来自构建时打进前端的 package.json——而后端的静态
版本配对检查只记 ERROR、不阻断启动。用户已决定：发现旧版 dist 就自动重建，
构建成功且版本匹配后才继续静态模式；匹配时不重复构建。

版本的单源有两处且必须相等：
  1. frontend\package.json 的 version（构建时由 vite 写进 dist\version.json，
     也是页头显示的那个）；
  2. backend\app\config.py 的 app_version（/api/health 报的那个）。
两者不等说明版本号只改了一半，此时重建也匹配不上，所以直接报错而不是反复构建。
#>

function Get-FrontendPackageVersion {
    param([Parameter(Mandatory = $true)][string]$FrontendDirectory)

    # 与 Get-ResumeForgeSourceVersion 同一定位：这是"构建时会被打进产物"的那个
    # 版本，dist\version.json 就是它写出来的。读不到就返回 $null，由调用方报错。
    $packagePath = Join-Path $FrontendDirectory "package.json"
    if (-not (Test-Path -LiteralPath $packagePath -PathType Leaf)) {
        return $null
    }
    try {
        $package = Get-Content -LiteralPath $packagePath -Raw -Encoding utf8 | ConvertFrom-Json
    }
    catch {
        return $null
    }
    if ($null -eq $package) {
        return $null
    }
    $versionProperty = $package.PSObject.Properties['version']
    if ($null -eq $versionProperty -or [string]::IsNullOrWhiteSpace([string]$versionProperty.Value)) {
        return $null
    }
    return ([string]$versionProperty.Value).Trim()
}

function Get-DistVersionState {
    param([Parameter(Mandatory = $true)][string]$FrontendDirectory)

    # 返回三态而不是单个版本号：缺失、损坏、可用要能分别给出人话，测试也要能
    # 逐条断言。只有"可用且等于源码版本、且口味为生产版"才算新鲜。
    $markerPath = Join-Path $FrontendDirectory "dist\version.json"
    $state = [pscustomobject]@{
        Version  = $null
        Flavor   = "production"
        IsUsable = $false
        Reason   = "missing"
    }
    if (-not (Test-Path -LiteralPath $markerPath -PathType Leaf)) {
        return $state
    }
    try {
        $marker = Get-Content -LiteralPath $markerPath -Raw -Encoding utf8 | ConvertFrom-Json
    }
    catch {
        $state.Reason = "invalid"
        return $state
    }
    if ($null -eq $marker) {
        $state.Reason = "invalid"
        return $state
    }
    $versionProperty = $marker.PSObject.Properties['version']
    if ($null -eq $versionProperty -or [string]::IsNullOrWhiteSpace([string]$versionProperty.Value)) {
        $state.Reason = "invalid"
        return $state
    }
    $flavorProperty = $marker.PSObject.Properties['flavor']
    # 老产物没有 flavor 字段：按生产版处理（兼容）；显式写了非 production 才判为演示产物。
    $state.Flavor = if ($null -ne $flavorProperty -and -not [string]::IsNullOrWhiteSpace([string]$flavorProperty.Value)) {
        ([string]$flavorProperty.Value).Trim()
    }
    else {
        "production"
    }
    $state.Version = ([string]$versionProperty.Value).Trim()
    $state.IsUsable = $true
    $state.Reason = "ok"
    return $state
}

function Compare-FrontendBuildVersion {
    param(
        [AllowNull()][string]$SourceVersion,
        [AllowNull()][object]$DistState
    )

    # 纯比较：新鲜返回 $null，否则返回"为什么不新鲜"的一句话。
    # 单独成函数是为了让四种形态（匹配 / 过期 / 缺失 / 损坏）都能离线断言。
    if ($null -eq $DistState -or -not $DistState.IsUsable) {
        $reason = if ($null -ne $DistState) { [string]$DistState.Reason } else { "missing" }
        if ($reason -eq "invalid") {
            return "dist\version.json 不是有效的版本标记（缺少 version 字段或内容损坏）"
        }
        return "dist\version.json 不存在"
    }
    if ([string]::IsNullOrWhiteSpace($SourceVersion)) {
        return "读不到源码版本，无法判断静态产物是否过期"
    }
    if ($DistState.Flavor -ne "production") {
        return "静态产物是在线体验演示版（flavor=$($DistState.Flavor)），需要重建为生产版"
    }
    if ([string]$DistState.Version -ne $SourceVersion) {
        return "静态产物是 $($DistState.Version)，源码是 $SourceVersion"
    }
    return $null
}

function Invoke-FrontendProductionBuild {
    param([Parameter(Mandatory = $true)][string]$FrontendDirectory)

    # 依赖只在 node_modules 缺失时安装，且只用 --frozen-lockfile：锁文件与
    # package.json 不一致时宁可报错，也不要悄悄解析出另一套版本。
    if (-not (Test-Path -LiteralPath (Join-Path $FrontendDirectory "package.json") -PathType Leaf)) {
        throw "找不到 $FrontendDirectory\package.json，无法构建前端。"
    }

    $nodeRuntime = Ensure-NodeRuntime
    $pnpmLauncher = Resolve-PnpmLauncher -NodeRuntime $nodeRuntime
    $viteCommandPath = Join-Path $FrontendDirectory "node_modules\.bin\vite.cmd"
    $needsInstall = -not (Test-Path -LiteralPath $viteCommandPath -PathType Leaf)

    Push-Location -LiteralPath $FrontendDirectory
    try {
        # 原生命令的 stderr 在 $ErrorActionPreference = "Stop" 下会变成终止性
        # NativeCommandError（PS 5.1），而 tsc / vite 的告警与进度都走 stderr。
        # 这一段单独降级，成败只看退出码。
        $previousErrorAction = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            if ($needsInstall) {
                Write-Host "首次构建：正在安装前端依赖（pnpm install --frozen-lockfile）..."
                & $pnpmLauncher.FilePath @($pnpmLauncher.PrefixArguments) install --frozen-lockfile `
                    --fetch-timeout=1800000 --config.fetch-retries=5
                if ($LASTEXITCODE -ne 0) {
                    throw "pnpm install --frozen-lockfile 失败（退出码 $LASTEXITCODE）。"
                }
            }
            & $pnpmLauncher.FilePath @($pnpmLauncher.PrefixArguments) run build
            if ($LASTEXITCODE -ne 0) {
                throw "pnpm run build 失败（退出码 $LASTEXITCODE）。"
            }
        }
        finally {
            $ErrorActionPreference = $previousErrorAction
        }
    }
    finally {
        Pop-Location
    }
}

function Sync-StaticFrontendBuild {
    param(
        [Parameter(Mandatory = $true)][string]$FrontendDirectory,
        [Parameter(Mandatory = $true)][string]$BackendDirectory,
        # 测试注入点：默认走真实的 pnpm 构建，用例传一个假的 runner 就能覆盖
        # "构建失败 / 构建成功但标记仍不对" 两条分支，不必真的装依赖。
        [scriptblock]$BuildRunner = $null
    )

    $frontendVersion = Get-FrontendPackageVersion -FrontendDirectory $FrontendDirectory
    $backendVersion = Get-ResumeForgeSourceVersion -BackendDirectory $BackendDirectory

    if ([string]::IsNullOrWhiteSpace($frontendVersion)) {
        throw ("读不到前端源码版本：$FrontendDirectory\package.json 缺失、无法解析，或没有 version 字段。`n" +
            "怎么办：`n" +
            "  1) 发布包：重新下载完整安装包（frontend\package.json 是随包发布的）；`n" +
            "  2) 源码检出：确认 frontend\package.json 没有被删改，再重新双击 start.cmd。")
    }
    if ([string]::IsNullOrWhiteSpace($backendVersion)) {
        throw ("读不到后端源码版本：$BackendDirectory\app\config.py 缺失，或里面没有 app_version。`n" +
            "怎么办：确认 backend\app\config.py 没有被删改，再重新双击 start.cmd。")
    }
    if ($frontendVersion -ne $backendVersion) {
        throw ("源码版本不一致：frontend\package.json 是 $frontendVersion，backend\app\config.py 是 $backendVersion。`n" +
            "页头版本来自前者，/api/health 来自后者；两者不等时重建也匹配不上，所以这次不构建、也不启动。`n" +
            "怎么办：在仓库根目录执行 python scripts/bump_version.py，或手工把两处改成同一个版本，再重新启动。")
    }

    $distState = Get-DistVersionState -FrontendDirectory $FrontendDirectory
    $staleReason = Compare-FrontendBuildVersion -SourceVersion $frontendVersion -DistState $distState
    if ($null -eq $staleReason) {
        Write-Host "前端静态产物已是最新版本 $frontendVersion。"
        return
    }

    Write-Host "检测到前端静态产物与源码不一致（$staleReason），正在重新构建..."
    Write-Host "构建会先做类型检查再打包，通常 1-2 分钟；只在这台机器的产物落后时发生一次。"

    if ($null -eq $BuildRunner) {
        $BuildRunner = { param($Directory) Invoke-FrontendProductionBuild -FrontendDirectory $Directory }
    }
    try {
        & $BuildRunner $FrontendDirectory
    }
    catch {
        throw ("前端静态产物构建失败：$($_.Exception.Message)`n" +
            "不会用旧版本继续启动——那会让页头显示过期的版本号。`n" +
            "怎么办：`n" +
            "  1) 在 frontend 目录手动执行 pnpm install --frozen-lockfile 与 pnpm run build，看完整报错；`n" +
            "  2) 确认 Node.js 20.19 或更新版本可用（启动器也能自动准备便携版）；`n" +
            "  3) 网络不通时先设好 HTTP_PROXY / HTTPS_PROXY，或换用 npmmirror 源；`n" +
            "  4) 仍失败：把上面的报错原文发到项目的 GitHub Issues。")
    }

    $rebuiltState = Get-DistVersionState -FrontendDirectory $FrontendDirectory
    if (-not $rebuiltState.IsUsable -or [string]$rebuiltState.Version -ne $frontendVersion -or $rebuiltState.Flavor -ne "production") {
        $actual = if ($rebuiltState.IsUsable) { "v$($rebuiltState.Version) / flavor=$($rebuiltState.Flavor)" } else { "不可用（$($rebuiltState.Reason)）" }
        throw ("构建命令结束了，但 dist\version.json 是 $actual，期望 $frontendVersion / flavor=production。`n" +
            "这说明构建没有真正写出新的版本标记（可能被中断，或 frontend\vite.config.ts 的 version.json 插件失效）。`n" +
            "怎么办：在 frontend 目录执行 pnpm run build 看完整输出；仍不对就把输出发到 GitHub Issues。")
    }
    Write-Host "前端静态产物已重建为 $frontendVersion。"
}
