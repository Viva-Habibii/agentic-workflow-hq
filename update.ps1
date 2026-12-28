# Replaces an installed Agentic Workflow Headquarters with this version. The old one is kept as a backup, and comes back if a step fails.
# That is not one single step: if the computer stops halfway, run this again and it says where the old version is.
# config.yaml is not touched, so it is not in this backup. Close Hermes first.
. (Join-Path $PSScriptRoot 'installer\common.ps1')

Assert-Source
$h = Resolve-HermesHome
$dst = Join-Path $h "plugins\$Plugin"
$desk = Join-Path $h "desktop-plugins\$Plugin"
Assert-Owned $dst $desk
$from = Get-Version $dst
$backup = New-BackupFolder $h
$done = $false
$moved = @(); $placed = @()
try {
    $new = Join-Path $backup 'new'
    foreach ($f in $RuntimeFiles) { Copy-Verified (Join-Path $Source $f) (Join-Path $new "plugin\$f") }
    Copy-Verified (Join-Path $Source 'desktop\plugin.js') (Join-Path $new 'page\plugin.js')
    # Files you added yourself come along.
    $kept = @(Get-RelativeFiles $dst | Where-Object { -not (Test-OurFile $_) })
    foreach ($f in $kept) { Copy-Verified (Join-Path $dst $f) (Join-Path $new "plugin\$f") }
    $hadPage = [bool](Get-Entry $desk)
    if ($hadPage) { foreach ($f in @(Get-RelativeFiles $desk | Where-Object { $_ -ne 'plugin.js' })) { Copy-Verified (Join-Path $desk $f) (Join-Path $new "page\$f") } }

    # Each old folder leaves in one move, the plugin first. Then the new page goes in, and the plugin last.
    foreach ($step in @(@('plugin', $dst, $true), @('page', $desk, $hadPage))) {
        if (-not $step[2]) { continue }
        [IO.Directory]::Move($step[1], (Join-Path $backup "old-$($step[0])"))
        $moved = @(, @($step[0], $step[1])) + $moved  # comes back in the opposite order
    }
    foreach ($step in @(@('page', $desk), @('plugin', $dst))) {
        New-Item -ItemType Directory -Force -Path (Split-Path $step[1] -Parent) | Out-Null
        New-Item -ItemType Directory -Path $step[1] | Out-Null
        $placed += $step[1]
        Copy-Folder (Join-Path $new $step[0]) $step[1]
    }
    Assert-Installed $dst $desk
    # Looked up again in the old folders, so a file that was added in the meantime counts as well.
    $kept = @(Get-RelativeFiles (Join-Path $backup 'old-plugin') | Where-Object { -not (Test-OurFile $_) })
    Assert-Kept (Join-Path $backup 'old-plugin') $dst $kept
    $keptPage = @()
    if ($hadPage) {
        $keptPage = @(Get-RelativeFiles (Join-Path $backup 'old-page') | Where-Object { $_ -ne 'plugin.js' })
        Assert-Kept (Join-Path $backup 'old-page') $desk $keptPage
    }
    $done = $true
} finally {
    if (-not $done) {
        foreach ($path in $placed) { Remove-Item -LiteralPath $path -Recurse -Force -ErrorAction Continue }
        $back = $true
        foreach ($m in $moved) {
            try { [IO.Directory]::Move((Join-Path $backup "old-$($m[0])"), $m[1]) } catch { $back = $false; Write-Host "$_" }
        }
        if ($back) {
            Remove-Item -LiteralPath $backup -Recurse -Force -ErrorAction Continue
            Write-Host 'UPDATE FAILED. The version you had is back in place. If a file was in use, close Hermes and try again.'
        } else { Write-Host "UPDATE FAILED, and the old version could not be put back by itself. It is safe in $backup" }
    }
}
Remove-Item -LiteralPath (Join-Path $backup 'new') -Recurse -Force -ErrorAction SilentlyContinue

"Updated Agentic Workflow Headquarters from $from to $(Get-Version $Source) in $h"
if ($kept) { "Your own files in the plugin folder were kept: $($kept -join ', ')" }
if ($keptPage) { "Other files in the page folder were kept: $($keptPage -join ', ')" }
"The old version is saved in $backup (old-plugin and old-page; config.yaml is not in it, because an update does not change it)"
"In config.yaml the plugin is: $(Get-OwnState $h) (unchanged)"
'Restart Hermes to load the new version. Until then the old one keeps running.'
'UPDATE-DONE'
