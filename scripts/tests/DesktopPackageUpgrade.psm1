# SPDX-License-Identifier: Apache-2.0
Set-StrictMode -Version Latest

function ConvertTo-DesktopReleaseVersion([string]$Tag) {
    if ($Tag -cnotmatch '^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$') {
        throw "Expected a stable version tag (vMAJOR.MINOR.PATCH), got '$Tag'"
    }
    return [version]$Tag.Substring(1)
}

# macOS Intel（x64）安装包自 v2.4.0 起停止发布：外部简历的 PDF 读侧带进的 `cryptography`
# 从 50.x 起不再发 Intel macOS 的 wheel，Intel 机器首次运行会退化成源码构建并要求 Rust
# （CHANGELOG 2.4.0「不提供 Intel（x64）macOS 安装包」）。构建作业仍会产出 x64.dmg 供内部
# 排查，但它**不进 Release**。因此两条判定都要认这件事：
#   * 发布资产校验：≥ v2.4.0 的版本不再要求 macos/x64 的 dmg；
#   * 升级矩阵：基线本身没有 x64 安装包时，就没有「从它升级」这条路，不该排这个作业。
# 上游恢复 Intel wheel 之后，把这条版本线删掉即可（判定是数据驱动，不散落在各处）。
$script:MacosIntelDiscontinuedFrom = 'v2.4.0'

function Test-DesktopPackagePlatformDiscontinued(
    [string]$Platform,
    [string]$Architecture,
    [string]$Version
) {
    if ("$Platform/$Architecture" -cne 'macos/x64') { return $false }
    $discontinued = ConvertTo-DesktopReleaseVersion $script:MacosIntelDiscontinuedFrom
    return (ConvertTo-DesktopReleaseVersion "v$Version") -ge $discontinued
}

function Get-DesktopUpgradeBaselines(
    [string]$TargetTag,
    [string[]]$PublishedTags,
    [string]$FirstSupportedTag = 'v2.2.3',
    [switch]$Rehearsal
) {
    $target = ConvertTo-DesktopReleaseVersion $TargetTag
    $first = ConvertTo-DesktopReleaseVersion $FirstSupportedTag
    if ($FirstSupportedTag -cnotin $PublishedTags) {
        throw "Missing published upgrade baseline $FirstSupportedTag"
    }
    # A rehearsal builds its own newer candidate, so its target is always newer
    # than the first supported tag and the baseline is deliberately pinned to
    # that tag. Keep the early return: this path is the one that has actually
    # been verified end to end.
    if ($Rehearsal) { return $FirstSupportedTag }
    # Target older than the first upgradeable release means the caller mixed up
    # its inputs (the baseline would be newer than the build under test), so
    # this stays a hard failure.
    if ($target -lt $first) { throw "Upgrade target $TargetTag must be newer than $FirstSupportedTag" }
    # Target equal to the first upgradeable release ("public" rechecks whatever
    # the public Latest currently is, and Latest may still be that very
    # release): there is no older published release that supports in-app
    # upgrade, so the baseline set is genuinely empty. Returning nothing lets
    # the caller skip the upgrade job; throwing here would make the whole
    # "recheck public Latest" mode fail with no verification path left.
    if ($target -eq $first) { return @() }
    $previous = $PublishedTags |
        Where-Object { $_ -cmatch '^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$' } |
        ForEach-Object { ConvertTo-DesktopReleaseVersion $_ } |
        Where-Object { $_ -ge $first -and $_ -lt $target } |
        Sort-Object -Descending |
        Select-Object -First 1
    return @($FirstSupportedTag, "v$previous") | Select-Object -Unique
}

function Get-DesktopPackageAssetNames([string]$Platform, [string]$Architecture, [string]$Version) {
    $versionValue = ConvertTo-DesktopReleaseVersion "v$Version"
    switch ("$Platform/$Architecture") {
        'macos/x64' { $archName = 'x64'; $extension = 'dmg' }
        'macos/arm64' { $archName = 'arm64'; $extension = 'dmg' }
        'linux/x64' { $archName = 'x86_64'; $extension = 'AppImage' }
        'linux/arm64' { $archName = 'arm64'; $extension = 'AppImage' }
        default { throw "Unsupported desktop package target: $Platform/$Architecture" }
    }
    $package = "ResumeForge-$versionValue-$archName.$extension"
    return @($package, "$package.sha256")
}

function Get-DesktopPackageRunnerLabel([string]$Platform, [string]$Architecture) {
    switch ("$Platform/$Architecture") {
        'macos/x64' { return 'macos-15-intel' }
        'macos/arm64' { return 'macos-15' }
        'linux/x64' { return 'ubuntu-24.04' }
        'linux/arm64' { return 'ubuntu-24.04-arm' }
        default { throw "Unsupported desktop package runner: $Platform/$Architecture" }
    }
}

function Assert-DesktopPackageReleaseReady(
    $Release,
    [string]$Repository,
    [string]$TargetTag,
    [string]$Platform,
    [string]$Architecture
) {
    if ($Release.draft -or $Release.prerelease -or $Release.tag_name -cne $TargetTag) {
        throw "Public release is $($Release.tag_name). Expected stable $TargetTag."
    }
    $version = (ConvertTo-DesktopReleaseVersion $TargetTag).ToString()
    # 停发平台的资产不存在是**预期**，不是缺件：直接跳过，别让每个后续版本都红在这条上。
    if (Test-DesktopPackagePlatformDiscontinued $Platform $Architecture $version) {
        Write-Host "skip: $Platform/$Architecture 自 $script:MacosIntelDiscontinuedFrom 起不再随 Release 发布（$TargetTag）"
        return
    }
    foreach ($file in Get-DesktopPackageAssetNames $Platform $Architecture $version) {
        $assets = @($Release.assets | Where-Object name -CEQ $file)
        if ($assets.Count -ne 1 -or $assets[0].state -ne 'uploaded' -or $assets[0].size -le 0) {
            throw "Missing or incomplete public asset: $file"
        }
        $expectedUrl = "https://github.com/$Repository/releases/download/$TargetTag/$file"
        if ($assets[0].browser_download_url -cne $expectedUrl) {
            throw "Unexpected public download URL for $file"
        }
    }
}

function Assert-DesktopPackageChecksum([string]$Path) {
    $package = Get-Item -LiteralPath $Path -ErrorAction Stop
    $sidecar = [IO.File]::ReadAllText("$($package.FullName).sha256").TrimEnd()
    $hash = (Get-FileHash -LiteralPath $package.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($sidecar -cne "$hash  $($package.Name)") { throw "SHA-256 mismatch: $($package.Name)" }
}

Export-ModuleMember -Function Assert-DesktopPackageChecksum, Assert-DesktopPackageReleaseReady, ConvertTo-DesktopReleaseVersion, Get-DesktopPackageAssetNames, Get-DesktopPackageRunnerLabel, Get-DesktopUpgradeBaselines, Test-DesktopPackagePlatformDiscontinued
