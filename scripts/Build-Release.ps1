# SPDX-License-Identifier: Apache-2.0
<#
.SYNOPSIS
Builds the distributable ResumeForge zip from a git ref, then verifies it.

.DESCRIPTION
A release archive has to contain every tracked file and nothing else. A hand-made
zip once shipped without backend\app\data, so the backend died at import time with
FileNotFoundError and the user only saw "Backend exited ... See
runtime\backend.stderr.log". git archive cannot make that mistake: it copies the
tracked tree of the ref, applies the .gitattributes line endings, and leaves
everything .gitignore excludes behind (the personal database in backend\data,
backend\.env, runtime\, node_modules, caches).

After writing the archive this script re-opens it and checks both sides: the paths
a fresh machine cannot start without, and the paths that must never leak into a
release. An archive that fails verification is deleted instead of published.

.PARAMETER Ref
Git ref to package: a tag, branch or commit. Defaults to HEAD.

.PARAMETER OutputDirectory
Target directory for ResumeForge-<version>.zip. Defaults to <project>\dist.

.PARAMETER Platform
Which launcher set the archive should carry. "all" (default) keeps everything and
is the archive attached to the GitHub release. "windows" / "macos" / "linux"
produce the per-platform archives the website offers for direct download: each
keeps only its own launcher set, so the user who just downloaded one never has to
guess between start.cmd, start.command and start.sh. The other platforms'
launchers are removed AFTER git archive (which always emits the whole tree), and
verification runs per platform, so a pruning bug fails loudly instead of shipping
a half archive.

.PARAMETER IncludeDesktop
Also build the desktop shell (scripts\Build-Desktop.ps1 -Target win) and inject
the resulting NSIS installer into the archive under desktop/, so a user who
unzips the portable archive can run the one-click installer without visiting a
separate download page. Rejected with -Platform macos and with -Platform linux
(neither desktop target is wired: the dmg needs a real Mac, the AppImage needs a
Linux host) and with a -Ref other than HEAD
(Build-Desktop.ps1 assembles its payload from the working tree's HEAD, so the
installer would not match the packaged ref). Requires desktop\node_modules.

.PARAMETER DesktopSetupPath
Test hook for Test-Build-Release.ps1: with -IncludeDesktop, inject this
pre-built ResumeForge-Setup-<version>.exe instead of running electron-builder.
Lets the guard test exercise the whole injection + verification path on a
machine without desktop\node_modules. Never use it for a real release.

.EXAMPLE
.\scripts\Build-Release.ps1 -Ref v0.6.0
.EXAMPLE
.\scripts\Build-Release.ps1 -Ref v0.12.0 -Platform macos
.EXAMPLE
.\scripts\Build-Release.ps1 -IncludeDesktop -OutputDirectory D:\dist
#>
[CmdletBinding()]
param(
    [string]$Ref = "HEAD",
    [string]$OutputDirectory = "",
    [ValidateSet("all", "windows", "macos", "linux")]
    [string]$Platform = "all",
    [switch]$IncludeDesktop,
    [string]$DesktopSetupPath = ""
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$ProjectRoot = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($OutputDirectory)) {
    $OutputDirectory = Join-Path $ProjectRoot "dist"
}

# Paths a release cannot start without. backend\app\preflight.py checks the same
# ground for the running app; Test-Build-Release.ps1 asserts the two lists agree,
# so packaging stays verifiable on a machine that has no Python environment yet.
# Every path here is one backend/app/preflight.py refuses to start without. The
# list used to lag behind preflight (22 entries were missing, so the launcher and
# release-packaging test failed on every run while the archive was in fact fine);
# test Test-Build-Release.ps1 now compares the two lists in one direction, so a
# new resource added to preflight without being added here turns that test red.
$RequiredFiles = @(
    "backend/app/main.py",
    "backend/app/preflight.py",
    # Not a preflight requirement on purpose: the app starts fine without it and
    # falls back to a gradient disc. But the RELEASE must carry it -- `git archive`
    # only ships tracked files, and a missing mascot silently brings back the white
    # circle the maintainer asked us to remove. Checked against the archive entries
    # below, so an untracked asset fails the build instead of shipping.
    "backend/app/assets/lili/lili-orb-128.png",
    "backend/app/data/skills.json",
    "backend/app/data/ats_keywords.json",
    "backend/app/data/rag-assets.json",
    "backend/app/assets/sample/sample_dataset.zip",
    "backend/app/prompts/application_status.md",
    "backend/app/prompts/apply_greeting.md",
    "backend/app/prompts/assistant_system.md",
    # Session-title prompts: the app summarises a conversation title on first save
    # and refuses to start when the prompt is missing (preflight lists both).
    "backend/app/prompts/assistant_title.md",
    "backend/app/prompts/assistant_title_en.md",
    "backend/app/prompts/assistant_welcome.md",
    "backend/app/prompts/claim_draft.md",
    "backend/app/prompts/company_research_brief.md",
    "backend/app/prompts/drill_common.md",
    "backend/app/prompts/drill_contract.md",
    "backend/app/prompts/drill_evaluate.md",
    "backend/app/prompts/drill_review.md",
    "backend/app/prompts/external_resume_suggestions.md",
    "backend/app/prompts/image_extraction_addendum.md",
    "backend/app/prompts/interview_analysis.md",
    "backend/app/prompts/interview_answer.md",
    "backend/app/prompts/interview_answer_review.md",
    "backend/app/prompts/interview_closing.md",
    "backend/app/prompts/interview_followup.md",
    "backend/app/prompts/interview_material_image.md",
    "backend/app/prompts/interview_optimize_resume.md",
    "backend/app/prompts/interview_questions.md",
    "backend/app/prompts/interview_report.md",
    "backend/app/prompts/interview_system.md",
    "backend/app/prompts/job_analysis.md",
    "backend/app/prompts/job_comparison.md",
    "backend/app/prompts/job_match.md",
    "backend/app/prompts/job_multi_extract.md",
    "backend/app/prompts/job_text_extract.md",
    "backend/app/prompts/profile_text_extract.md",
    "backend/app/prompts/resume_fix_json.md",
    "backend/app/prompts/resume_generate_system.md",
    "backend/app/prompts/resume_generate_user.md",
    "backend/app/prompts/resume_phrases.md",
    "backend/app/prompts/resume_polish.md",
    "backend/app/prompts/resume_quality_retry.md",
    "backend/app/prompts/resume_revise.md",
    "backend/app/prompts/resume_rewrite_field.md",
    "backend/app/prompts/resume_template_import.md",
    "backend/app/prompts/resume_template_design_import.md",
    "backend/app/prompts/resume_risk.md",
    "backend/app/prompts/resume_star.md",
    "backend/app/prompts/resume_suggestions.md",
    "backend/app/prompts/resume_translate.md",
    "backend/app/prompts/resume_translate_batch.md",
    "backend/app/prompts/selection_polish.md",
    "backend/app/prompts/web_form_match.md",
    "backend/app/services/feature_catalog.py",
    "backend/app/templates/resume.html.j2",
    "backend/app/templates/resume_modern.html.j2",
    "backend/app/templates/resume_compact.html.j2",
    "backend/app/templates/resume_elegant.html.j2",
    "backend/app/templates/resume_technical.html.j2",
    "backend/app/templates/resume_minimal.html.j2",
    "backend/app/templates/resume_scholar.html.j2",
    "backend/app/templates/resume_editorial.html.j2",
    "backend/app/templates/resume_split.html.j2",
    "backend/app/templates/_resume_document.j2",
    "backend/app/templates/_resume_sections.j2",
    "backend/app/templates/_resume_fit_script.j2",
    "backend/requirements.txt",
    # The production dependency lock. Not a preflight requirement (preflight only
    # checks app assets), but the RELEASE must carry it: the first-run installers
    # on all three platforms install from this file and refuse to fall back to
    # requirements.txt, so a missing lock turns every fresh install into an
    # explicit failure. `git archive` ships tracked files, so this is a self-check
    # that the lock is actually tracked and present in the archive.
    "backend/requirements.runtime.lock.txt",
    "backend/alembic.ini",
    "frontend/package.json",
    # Both pnpm files are load-bearing, not bookkeeping: the launchers run
    # `pnpm install --frozen-lockfile`, which fails when the lockfile is missing OR
    # when it no longer matches the dependency configuration. After the npm->pnpm
    # migration the overrides and allowBuilds live in pnpm-workspace.yaml, so an
    # archive without it would hand every fresh install a lockfile it cannot satisfy.
    "frontend/pnpm-lock.yaml",
    "frontend/pnpm-workspace.yaml",
    "frontend/index.html",
    # RF-09 plan A: the launcher serves the built frontend from the backend, so
    # the release zip must carry the production assets. They are not tracked in
    # git (git archive cannot emit them); the build step below injects them into
    # the archive before verification runs, so a missing build fails loudly.
    "frontend/dist/index.html",
    "frontend/dist/version.json"
)

# Per-platform launcher sets. The "all" archive carries both launcher sets; the
# website's two download buttons hand out the pruned ones, so nobody has to guess
# which file to double-click. The GitHub release attaches all three -- see the
# naming note above `$suffix` for why the all-platform one is not optional.
$PlatformLaunchers = @{
    windows = @(
        "start.cmd",
        "stop.cmd",
        "update.cmd",
        "uninstall.cmd",
        # Desktop-launcher icon: the shortcut created by Create-DesktopShortcut.cmd
        # points at it (see scripts/Create-DesktopShortcut.ps1). The macOS
        # archive carries the .icns twin instead (see the prune lists below).
        "branding/resumeforge.ico",
        "Create-DesktopShortcut.cmd",
        "scripts/Start-ResumeForge.ps1",
        "scripts/Stop-ResumeForge.ps1",
        "scripts/Update-ResumeForge.ps1",
        "scripts/Uninstall-ResumeForge.ps1"
    )
    macos = @(
        "start.command",
        "stop.command",
        "update.command",
        "branding/resumeforge.icns",
        "scripts/macos/start.sh",
        "scripts/macos/stop.sh",
        "scripts/macos/update.sh",
        "scripts/macos/lib/common.sh",
        "scripts/macos/lib/python.sh",
        "scripts/macos/lib/node.sh",
        # The guard test travels with the macos launcher set: the windows archive
        # prunes scripts/macos together with this file, so it cannot live in the
        # common required list (the windows verification would then demand a file
        # that the windows archive deliberately does not carry).
        "scripts/tests/test-macos-launcher.sh"
    )
    linux = @(
        # Same three entry points as the other two platforms, one directory down:
        # the Linux user double-clicks (or runs) start.sh, and the AppImage is
        # only a fourth way in -- the zip archive has to keep working on its own.
        "start.sh",
        "stop.sh",
        "update.sh",
        # scripts/linux mirrors the scripts/macos layout file for file, so the
        # three platform launchers stay comparable one-to-one.
        "scripts/linux/start.sh",
        "scripts/linux/stop.sh"
    )
}

# Directory-shaped requirements, per platform: the Linux launcher set has no
# fixed list of library files (scripts/linux/lib/ grows as the launcher needs
# helpers), but an archive with an EMPTY scripts/linux/ is a launcher-less
# archive -- start.sh would be there and its library calls would all fail. The
# prefix check below is the same machinery $RequiredPrefixes already uses.
$PlatformPrefixes = @{
    linux = @(
        "scripts/linux/lib/"
    )
}

# What the OTHER platform's launcher set looks like, per platform:
#   $PrunePathspecs -- paths handed to `git archive ... :(exclude)<path>` so the
#   pruned archive simply never contains them (line endings and executable bits
#   therefore stay exactly as the "all" archive produces them);
#   $PrunePatterns  -- the same set as regexes, re-checked afterwards against the
#   finished archive so a pathspec typo fails verification instead of shipping.
# Kept next to the launcher lists on purpose: adding a launcher above without
# teaching the pruner about it means the pruned archive still carries the other
# platform's launcher, which the per-platform verification turns into a hard error.
$PrunePathspecs = @{
    windows = @(
        ":(exclude)start.command",
        ":(exclude)stop.command",
        ":(exclude)update.command",
        ":(exclude)scripts/macos",
        ":(exclude)scripts/tests/test-macos-launcher.sh",
        ":(exclude)branding/resumeforge.icns",
        ":(exclude)start.sh",
        ":(exclude)stop.sh",
        ":(exclude)update.sh",
        ":(exclude)scripts/linux"
    )
    macos = @(
        ":(exclude)start.cmd",
        ":(exclude)stop.cmd",
        ":(exclude)update.cmd",
        ":(exclude)uninstall.cmd",
        ":(exclude)branding/resumeforge.ico",
        ":(exclude)Create-DesktopShortcut.cmd",
        ":(exclude,glob)scripts/*.ps1",
        ":(exclude,glob)scripts/tests/*.ps1",
        ":(exclude)start.sh",
        ":(exclude)stop.sh",
        ":(exclude)update.sh",
        ":(exclude)scripts/linux"
    )
    linux = @(
        ":(exclude)start.cmd",
        ":(exclude)stop.cmd",
        ":(exclude)update.cmd",
        ":(exclude)uninstall.cmd",
        ":(exclude)branding/resumeforge.ico",
        ":(exclude)Create-DesktopShortcut.cmd",
        ":(exclude,glob)scripts/*.ps1",
        ":(exclude,glob)scripts/tests/*.ps1",
        ":(exclude)start.command",
        ":(exclude)stop.command",
        ":(exclude)update.command",
        ":(exclude)scripts/macos",
        ":(exclude)scripts/tests/test-macos-launcher.sh",
        ":(exclude)branding/resumeforge.icns"
    )
}

$PrunePatterns = @{
    windows = @(
        "^start\.command$",
        "^stop\.command$",
        "^update\.command$",
        "^scripts/macos/",
        "^branding/resumeforge\.icns$",
        "^start\.sh$",
        "^stop\.sh$",
        "^update\.sh$",
        "^scripts/linux/"
    )
    macos = @(
        "^start\.cmd$",
        "^stop\.cmd$",
        "^update\.cmd$",
        "^uninstall\.cmd$",
        "^branding/resumeforge\.ico$",
        "^Create-DesktopShortcut\.cmd$",
        "^scripts/[^/]+\.ps1$",
        "^scripts/tests/.*\.ps1$",
        "^start\.sh$",
        "^stop\.sh$",
        "^update\.sh$",
        "^scripts/linux/"
    )
    linux = @(
        "^start\.cmd$",
        "^stop\.cmd$",
        "^update\.cmd$",
        "^uninstall\.cmd$",
        "^branding/resumeforge\.ico$",
        "^Create-DesktopShortcut\.cmd$",
        "^scripts/[^/]+\.ps1$",
        "^scripts/tests/.*\.ps1$",
        "^start\.command$",
        "^stop\.command$",
        "^update\.command$",
        "^scripts/macos/",
        "^branding/resumeforge\.icns$"
    )
}

# Must contain at least one file each. Every prompt and the skill dictionary are
# named individually above; these cover directories whose size is not fixed.
$RequiredPrefixes = @(
    "backend/app/data/",
    "backend/migrations/versions/",
    "frontend/src/"
)

# Must never appear in a release: the maintainer's database and configuration,
# local runtimes, build output and caches. Matched as regexes against the path
# inside the archive.
$ForbiddenPatterns = @(
    "^backend/data/",
    "^backend/\.venv/",
    "^frontend/node_modules/",
    "^runtime/",
    "^\.git/",
    "(^|/)\.env(\.|$)",
    "(^|/)__pycache__/",
    "(^|/)\.pytest_cache/",
    # One dependency tree, one lockfile. This repository moved npm -> pnpm on
    # 2026-11-16; a stray `npm install` regenerates package-lock.json, and a
    # package carrying both hands the installer two conflicting resolutions.
    # pnpm-lock.yaml wins, so the stale file looks harmless right up until
    # something reads it -- the same double-lockfile state the migration removed.
    "(^|/)package-lock\.json$"
)

# Tracked paths that only look forbidden: the example configuration is meant to
# ship, and .gitignore keeps the real .env out with a "!.env.example" exception.
# Matches in any directory (backend/ and frontend/ both have one).
#
# frontend/.env.demo is the second exception, for a different reason: it is not a
# user configuration at all but the build-mode switch for the online demo bundle
# (`vite build --mode demo` reads it, and it only holds VITE_DEMO_MODE=1). It has
# to be tracked so the demo build is reproducible from a clean clone, and
# .gitignore re-includes it for exactly that reason. Shipping it to end users
# would be pointless but harmless; excluding it is the tidier contract, since
# anything matching `\.env` in a release archive otherwise signals a leak. The
# pattern is anchored so it cannot accidentally exempt `frontend/.env.demo.local`
# (which is gitignored, but a future `!.env.demo.*` exception would be a real
# leak: that file carries local parent-origin allowlist entries).
$AllowedPathPattern = "(^|/)\.env\.example$|^frontend/\.env\.demo$"

function Invoke-GitCapture {
    param([string[]]$Arguments)

    # Native stderr output becomes a terminating error under
    # ErrorActionPreference = "Stop", and several probes below are expected to fail
    # (git describe on a commit that carries no tag). The exit code is the signal.
    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        return @(& git -C $ProjectRoot @Arguments 2>$null)
    }
    finally {
        $ErrorActionPreference = $previousPreference
    }
}

function Get-RefAppVersion {
    # Read the version from the ref being packaged, not from the working tree: a
    # checkout of HEAD packaging tag v0.5.0 would otherwise name the archive with
    # the wrong version.
    # No $LASTEXITCODE check here: it belongs to the scope of the call, and the
    # helper runs the native command in its own. Empty output means the ref does
    # not carry the file.
    $lines = @(Invoke-GitCapture -Arguments @("show", "${Ref}:backend/app/config.py"))
    if ($lines.Count -eq 0) {
        throw "Ref '$Ref' does not contain backend/app/config.py."
    }
    $content = $lines -join "`n"
    $match = [regex]::Match($content, 'app_version:\s*str\s*=\s*"([^"]+)"')
    if (-not $match.Success) {
        throw "Could not read app_version from backend/app/config.py at '$Ref'."
    }
    return $match.Groups[1].Value
}

function Get-ArchiveEntryList {
    param([string]$ArchivePath)

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::OpenRead($ArchivePath)
    try {
        # Directory entries carry an empty Name; only files matter here.
        return @($archive.Entries | Where-Object { $_.Name -ne "" } | ForEach-Object { $_.FullName })
    }
    finally {
        $archive.Dispose()
    }
}

if ($null -eq (Get-Command git -ErrorAction SilentlyContinue)) {
    throw "git was not found on PATH. This script packages a git ref; install Git, or hand out an existing release zip."
}

# -IncludeDesktop contract checks run BEFORE anything is built: a bad combination
# must fail in milliseconds, not after a full npm build has already run.
if ($IncludeDesktop) {
    if ($Platform -eq "macos") {
        throw "-IncludeDesktop is not supported with -Platform macos: no mac desktop target is wired (the dmg still needs a real Mac)."
    }
    if ($Platform -eq "linux") {
        throw "-IncludeDesktop is not supported with -Platform linux: the AppImage is built on a Linux host by scripts/build-desktop-linux.sh, so it cannot be injected into a zip built here."
    }
    if ($Ref -ne "HEAD") {
        throw "-IncludeDesktop requires -Ref HEAD: Build-Desktop.ps1 assembles its payload from the working tree's HEAD via git archive, so the installer would not match the packaged ref '$Ref'."
    }
}

$version = Get-RefAppVersion
$headCommit = @(Invoke-GitCapture -Arguments @("rev-parse", "--short", $Ref))[0]
# Empty when the ref carries no tag, which is the normal case while developing.
$tag = @(Invoke-GitCapture -Arguments @("describe", "--tags", "--exact-match", $Ref))
$tag = if ($tag.Count -gt 0) { $tag[0] } else { "" }
$pendingChanges = @(Invoke-GitCapture -Arguments @("status", "--porcelain"))

# Required files for THIS archive: the common list plus the launcher set it carries.
#
# PowerShell variables are CASE-INSENSITIVE: $activePrunePatterns and the
# $PrunePatterns table above would be the *same* variable if the only difference
# were letter case (measured: the array assignment silently replaced the table,
# and the table lookup then failed as a baffling "cannot convert String to
# Int32"). That is why the per-platform actives are named with the "active"
# prefix instead of a different casing of the tables.
$platformRequired = @($RequiredFiles)
$activePrunePathspecs = @()
$activePrunePatterns = @()
$activePrefixes = @($RequiredPrefixes)
if ($Platform -eq "all") {
    $platformRequired = @($RequiredFiles) + $PlatformLaunchers["windows"] + $PlatformLaunchers["macos"]
    # The all-platform archive is never pruned -- it simply carries the tracked
    # tree, so the Linux launcher set lands in it as soon as those files are
    # tracked. Requiring them here is therefore conditional on the ref actually
    # having them: an unconditional requirement would turn every -Platform all
    # build red on a checkout where scripts/linux has not landed yet, which is
    # exactly the window in which the Linux port is being written.
    $linuxLauncherEntries = @(Invoke-GitCapture -Arguments @("ls-tree", "-r", "--name-only", $Ref, "--", "start.sh"))
    if ($linuxLauncherEntries.Count -gt 0) {
        $platformRequired += $PlatformLaunchers["linux"]
        $activePrefixes += @($PlatformPrefixes["linux"])
    }
}
else {
    $platformRequired = @($RequiredFiles) + $PlatformLaunchers[$Platform]
    $activePrunePathspecs = @($PrunePathspecs[$Platform])
    $activePrunePatterns = @($PrunePatterns[$Platform])
    if ($PlatformPrefixes.ContainsKey($Platform)) {
        $activePrefixes += @($PlatformPrefixes[$Platform])
    }
}

# The all-platform archive's *file name* is load-bearing, not cosmetic. The in-app
# updater in 0.14.2 and earlier picks the first ".zip" after sorting by name, so
# "-all.zip" (a < l < m < w) is what those users download when they press
# "restart and install" -- a package that actually installs, instead of the macOS
# one that always fails validation. Renaming it back to ResumeForge-<version>.zip
# sorts last and turns the in-app update into a button that always errors for
# every existing user, so Test-Build-Release.ps1 pins the name.
# Adding the -linux archive keeps that order intact ("-all" still sorts first:
# a < l < m < w), which is the only property the old updater depends on.
$suffix = if ($Platform -eq "all") { "-all" } else { "-$Platform" }
$archiveName = "ResumeForge-$version$suffix.zip"
$archivePath = Join-Path $OutputDirectory $archiveName
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
if (Test-Path -LiteralPath $archivePath) {
    Remove-Item -LiteralPath $archivePath -Force
}

$prefix = "ResumeForge-$version/"
& git -C $ProjectRoot archive --format=zip "--prefix=$prefix" -o $archivePath $Ref
if ($LASTEXITCODE -ne 0) {
    throw "git archive failed for ref '$Ref' (exit $LASTEXITCODE)."
}

if ($activePrunePathspecs.Count -gt 0) {
    # git archive always emits the whole tree and cannot exclude paths by itself,
    # but its pathspec machinery can: pass :(exclude)<path> after the ref. Doing
    # it this way (instead of rewriting the zip by hand) keeps line endings from
    # .gitattributes and the executable bits from the tree exactly as the "all"
    # archive produces them -- those are the two things a Mac user cannot fix.
    # The table already carries the :(exclude) magic (glob where needed), so the
    # tokens are passed through verbatim.
    $pathArguments = @($activePrunePathspecs)
    Remove-Item -LiteralPath $archivePath -Force
    & git -C $ProjectRoot archive --format=zip "--prefix=$prefix" -o $archivePath $Ref -- $pathArguments
    if ($LASTEXITCODE -ne 0) {
        throw "git archive (pruned) failed for ref '$Ref' (exit $LASTEXITCODE)."
    }
}

# --- frontend production assets (RF-09 plan A) ---
#
# The launcher's frontend-mode "auto" serves frontend\dist from the backend
# itself, so the release zip must carry the built assets. They are not tracked
# in git -- git archive can never emit them -- so they are built here and
# injected into the archive. A failed build aborts the release: shipping a
# "dev-only" package that needs Node at runtime is a maintainer decision, and
# the decision was NO.
$frontendDirectory = Join-Path $ProjectRoot "frontend"
$distDirectory = Join-Path $frontendDirectory "dist"
$distVersionFile = Join-Path $distDirectory "version.json"
$distIndexFile = Join-Path $distDirectory "index.html"

function Get-DistVersion {
    # Returns the version declared by frontend\dist\version.json, or $null when
    # the file is missing or unparsable (both mean "not a usable build").
    if (-not (Test-Path -LiteralPath $distVersionFile -PathType Leaf)) {
        return $null
    }
    try {
        return [regex]::Match((Get-Content -LiteralPath $distVersionFile -Raw -ErrorAction Stop), '"version"\s*:\s*"([^"]+)"').Groups[1].Value
    }
    catch {
        return $null
    }
}

# A fresh dist whose version.json already matches the ref being packaged can be
# reused -- the guard test runs this script three times, and a release machine
# re-running the build for an unchanged tree gains nothing. Delete frontend\dist
# to force a rebuild.
$distVersion = Get-DistVersion
if ((Test-Path -LiteralPath $distIndexFile -PathType Leaf) -and ($distVersion -eq $version)) {
    Write-Host "frontend\dist already matches version $version; reusing it (delete frontend\dist to force a rebuild)."
}
else {
    # pnpm is not shipped with Node, so it cannot be located by a fixed path the way
    # npm.cmd could. Prefer Node's own corepack: it fetches the version pinned by
    # package.json's `packageManager` field, so the version used here is the same
    # one the launchers and CI use. Only then fall back to a pnpm already on PATH.
    $pnpmCommand = $null
    $pnpmPrefix = @()
    $nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($null -eq $nodeCommand) {
        $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
    }
    if ($null -ne $nodeCommand) {
        foreach ($corepackName in @("corepack.cmd", "corepack")) {
            $corepackPath = Join-Path (Split-Path -Parent $nodeCommand.Source) $corepackName
            if (Test-Path -LiteralPath $corepackPath -PathType Leaf) {
                $pnpmCommand = $corepackPath
                $pnpmPrefix = @("pnpm")
                break
            }
        }
    }
    if ($null -eq $pnpmCommand) {
        $pnpmOnPath = Get-Command pnpm -ErrorAction SilentlyContinue
        if ($null -ne $pnpmOnPath) {
            $pnpmCommand = $pnpmOnPath.Source
        }
    }
    if ($null -eq $pnpmCommand) {
        throw "pnpm was not found (no corepack next to node, nothing on PATH). Building frontend\dist needs Node.js 20.19+ with its bundled corepack, or a global pnpm@12.21.0 (or delete frontend\dist if a stale build is blocking the version check)."
    }
    Write-Host "Building the frontend (pnpm install --frozen-lockfile, then pnpm run build)..."
    Push-Location -LiteralPath $frontendDirectory
    try {
        & $pnpmCommand @pnpmPrefix install --frozen-lockfile --fetch-timeout=1800000 --config.fetch-retries=5
        if ($LASTEXITCODE -ne 0) {
            throw "pnpm install --frozen-lockfile failed (exit $LASTEXITCODE). Release aborted: the archive must carry a working frontend\dist and the lockfile must match package.json."
        }
        & $pnpmCommand @pnpmPrefix run build
        if ($LASTEXITCODE -ne 0) {
            throw "pnpm run build failed (exit $LASTEXITCODE). Release aborted: shipping without frontend\dist would hand out a launcher that cannot show a page."
        }
    }
    finally {
        Pop-Location
    }
    $distVersion = Get-DistVersion
}

if (-not (Test-Path -LiteralPath $distIndexFile -PathType Leaf)) {
    throw "frontend\dist\index.html is missing after the frontend build step. Release aborted."
}
if ($distVersion -ne $version) {
    throw "frontend\dist\version.json reports '$distVersion' but the ref being packaged is '$version'. The frontend assets and the backend must come from the same version; rebuild the frontend at this commit and retry."
}

# Inject every file under frontend\dist into the archive, byte for byte (the
# build output is what a browser executes; no line-ending translation here).
Write-Host "Injecting frontend\dist into the archive..."
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$distRoot = (Get-Item -LiteralPath $distDirectory).FullName
$distFiles = @(Get-ChildItem -LiteralPath $distDirectory -Recurse -File)
if ($distFiles.Count -eq 0) {
    throw "frontend\dist is empty. Release aborted: the archive must carry built frontend assets."
}
$releaseArchive = [IO.Compression.ZipFile]::Open($archivePath, [IO.Compression.ZipArchiveMode]::Update)
try {
    foreach ($distFile in $distFiles) {
        $distRelative = $distFile.FullName.Substring($distRoot.Length + 1).Replace("\", "/")
        $entryName = $prefix + "frontend/dist/" + $distRelative
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $releaseArchive, $distFile.FullName, $entryName, [IO.Compression.CompressionLevel]::Optimal)
    }
}
finally {
    $releaseArchive.Dispose()
}

# --- desktop shell installer (optional injection) ---
#
# The desktop shell (Electron) packages the same backend + frontend\dist into a
# self-contained NSIS installer via scripts\Build-Desktop.ps1. With
# -IncludeDesktop the release archive additionally carries that installer under
# desktop/, so a user who unzips the portable archive can also run the
# one-click installer. Default OFF: the plain archive stays source + launchers
# only, which is what the in-app updater and the guard test expect.
$desktopSetupEntry = ""
if ($IncludeDesktop) {
    # desktop\package.json is what electron-builder names the artifact after,
    # so its version must be bumped in the same commit as backend\app\config.py.
    $desktopPackageFile = Join-Path $ProjectRoot "desktop\package.json"
    if (-not (Test-Path -LiteralPath $desktopPackageFile -PathType Leaf)) {
        throw "desktop\package.json is missing; the desktop shell is not wired into this tree."
    }
    try {
        $desktopVersion = (Get-Content -LiteralPath $desktopPackageFile -Raw -ErrorAction Stop | ConvertFrom-Json).version
    }
    catch {
        throw "desktop\package.json is not valid JSON; cannot verify the desktop version."
    }
    if ($desktopVersion -ne $version) {
        throw "desktop\package.json reports version '$desktopVersion' but the ref being packaged is '$version'. Bump desktop\package.json in the same commit as backend\app\config.py."
    }
    $expectedSetupName = "ResumeForge-Setup-$version.exe"
    $desktopSetupFile = Join-Path $ProjectRoot "desktop\out\$expectedSetupName"
    if ([string]::IsNullOrWhiteSpace($DesktopSetupPath)) {
        $desktopNodeModules = Join-Path $ProjectRoot "desktop\node_modules\electron"
        if (-not (Test-Path -LiteralPath $desktopNodeModules)) {
            throw "desktop\node_modules is missing - run pnpm install in desktop\ first (the desktop build needs electron-builder)."
        }
        Write-Host "Building the desktop shell (Build-Desktop.ps1 -Target win)..."
        & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $ProjectRoot "scripts\Build-Desktop.ps1") -Target win
        if ($LASTEXITCODE -ne 0) {
            throw "Build-Desktop.ps1 failed (exit $LASTEXITCODE). Release aborted."
        }
    }
    else {
        # Test hook: inject a prebuilt (or fixture) setup exe without running
        # electron-builder, so Test-Build-Release.ps1 can exercise the whole
        # injection + verification path on a machine without desktop\node_modules.
        Write-Host "Using the prebuilt desktop setup passed via -DesktopSetupPath..."
        $desktopSetupFile = $DesktopSetupPath
    }
    if (-not (Test-Path -LiteralPath $desktopSetupFile -PathType Leaf)) {
        throw "The desktop installer is missing at '$desktopSetupFile'. Release aborted."
    }
    if ((Split-Path -Leaf $desktopSetupFile) -ne $expectedSetupName) {
        throw "The desktop installer must be named '$expectedSetupName' (got '$(Split-Path -Leaf $desktopSetupFile)')."
    }
    Write-Host "Injecting the desktop installer into the archive..."
    $desktopArchive = [IO.Compression.ZipFile]::Open($archivePath, [IO.Compression.ZipArchiveMode]::Update)
    try {
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $desktopArchive, $desktopSetupFile, $prefix + "desktop/" + $expectedSetupName,
            [IO.Compression.CompressionLevel]::Optimal)
    }
    finally {
        $desktopArchive.Dispose()
    }
    # The verification below works from a fixed required list built earlier, so
    # the injected installer joins it here -- a silent injection failure must
    # fail the build like any other missing file would.
    $platformRequired += "desktop/$expectedSetupName"
    $desktopSetupEntry = "desktop/$expectedSetupName"
}


$entries = @(Get-ArchiveEntryList -ArchivePath $archivePath)
$relativePaths = @(
    $entries | ForEach-Object { if ($_.StartsWith($prefix, [StringComparison]::Ordinal)) { $_.Substring($prefix.Length) } else { $_ } }
)
$entrySet = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($relativePath in $relativePaths) {
    [void]$entrySet.Add($relativePath)
}

$problems = @()
foreach ($required in $platformRequired) {
    if (-not $entrySet.Contains($required)) {
        $problems += "missing file: $required"
    }
}
foreach ($pattern in $activePrunePatterns) {
    # Pruned means GONE: a single-platform archive that still carries the other
    # platform's launcher hands the user the exact confusion this option exists
    # to remove ("picked macos, got start.cmd").
    $leaked = @($relativePaths | Where-Object { $_ -match $pattern })
    if ($leaked.Count -gt 0) {
        $problems += "platform $Platform must not carry: $($leaked[0])"
    }
}
foreach ($requiredPrefix in $activePrefixes) {
    # Not $matches: that is the automatic variable -match writes into, and
    # clobbering it makes later -match tests in this scope read stale data.
    $matchedPaths = @($relativePaths | Where-Object { $_.StartsWith($requiredPrefix, [StringComparison]::OrdinalIgnoreCase) })
    if ($matchedPaths.Count -eq 0) {
        $problems += "missing directory contents: $requiredPrefix"
    }
}
foreach ($pattern in $ForbiddenPatterns) {
    $leaked = @($relativePaths | Where-Object { $_ -notmatch $AllowedPathPattern -and $_ -match $pattern })
    if ($leaked.Count -gt 0) {
        $problems += "must not be packaged: $($leaked[0])"
    }
}
if ($problems.Count -gt 0) {
    Remove-Item -LiteralPath $archivePath -Force -ErrorAction SilentlyContinue
    $report = $problems -join "`n  "
    throw ("Archive verification failed, so it was deleted:`n  " + $report)
}

$sizeInMegabytes = [math]::Round((Get-Item -LiteralPath $archivePath).Length / 1MB, 2)

# SHA256 sidecar next to the archive. Two reasons it matters here:
#   1. Users who hit an antivirus / SmartScreen prompt should be able to verify that the
#      file they downloaded is byte-identical to what was built here.
#   2. Without -IncludeDesktop the package ships no .exe/.msi at all (only source,
#      scripts and docs), so the checksum is the concrete thing a cautious user can
#      actually check. With -IncludeDesktop exactly one exe is added, under
#      desktop/, and the same hash covers it.
# Written in the conventional "<hash>  <filename>" format with an LF line ending
# so `sha256sum -c` works on macOS/Linux too. Set-Content appends CRLF on
# Windows, which makes shasum treat the trailing "\r" as part of the file name
# and fail every cross-platform check.
$hash = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
$checksumPath = "$archivePath.sha256"
$checksumLine = "$hash  $([System.IO.Path]::GetFileName($archivePath))"
[System.IO.File]::WriteAllText($checksumPath, "$checksumLine`n", [System.Text.Encoding]::ASCII)

Write-Host ""
Write-Host "Archive  : $archivePath"
Write-Host "Platform : $Platform"
Write-Host "Ref      : $Ref ($headCommit)"
if ($tag) {
    Write-Host "Tag      : $tag"
}
Write-Host "Contents : $($entries.Count) files, $sizeInMegabytes MB"
if ($desktopSetupEntry) {
    Write-Host "Desktop  : $desktopSetupEntry (NSIS installer, built from the same payload)"
}
Write-Host "SHA256   : $hash"
Write-Host "Checksum : $checksumPath"
Write-Host "Verified : $($platformRequired.Count) required files present, $($activePrefixes.Count) required directories non-empty, $($ForbiddenPatterns.Count) forbidden patterns absent"
if ($pendingChanges.Count -gt 0 -and $Ref -eq "HEAD") {
    Write-Warning "The working tree has uncommitted changes. The archive contains the committed state of HEAD only; commit first if you meant to ship them."
}
Write-Host ""
if ($Platform -eq "all") {
    Write-Host "Next: attach this file to the GitHub release for v$version. The website's download buttons serve the -Platform windows / -Platform macos / -Platform linux archives instead."
}
elseif ($Platform -eq "linux") {
    Write-Host "Next: copy this archive to the website's download/ directory -- that is what the site's linux button serves. The AppImage itself is built separately, on a Linux host: bash scripts/build-desktop-linux.sh."
}
else {
    Write-Host "Next: copy this archive to the website's download/ directory -- that is what the site's $Platform button serves."
}
