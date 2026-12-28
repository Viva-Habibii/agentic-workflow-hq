# Installs Agentic Workflow Headquarters into Hermes on Windows. If a step fails, the steps before it are taken back. That is not one single
# step: if the computer stops halfway, a part of the files can stay behind. Close Hermes first.
# -FilesOnly copies the files without running the hermes command; you then switch the plugin on yourself.
param([switch]$FilesOnly)
. (Join-Path $PSScriptRoot 'installer\common.ps1')

Assert-Source
$h = Resolve-HermesHome
$dst = Join-Path $h "plugins\$Plugin"
$desk = Join-Path $h "desktop-plugins\$Plugin"
$config = Join-Path $h 'config.yaml'
foreach ($path in $dst, $desk) {
    if (Get-Entry $path) { throw "Something is already installed at $path. To update Agentic Workflow Headquarters, use update.ps1. Nothing was changed." }
}
$cli = $null
if (-not $FilesOnly) {
    $cli = Resolve-HermesCommand $h
    if (-not $cli) { throw 'The hermes command was not found. Set HERMES_BIN to its full path, or use -FilesOnly. Nothing was changed.' }
    Test-HermesCommand $cli $h
}
$state = Get-OwnState $h
if ($state -eq 'unclear') { throw 'config.yaml has a plugins: section that these scripts cannot read. Nothing was changed. Write plugins:, enabled: and disabled: without quotes, each on its own line, with one - name on each line under them, then run install.ps1 again.' }

$backup = New-BackupFolder $h
$done = $false; $ran = $false; $placed = @()
try {
    Copy-Verified $config (Join-Path $backup 'config.yaml')
    # Everything is copied and checked in the backup folder first, then copied to the final place and checked again.
    $new = Join-Path $backup 'new'
    foreach ($f in $RuntimeFiles) { Copy-Verified (Join-Path $Source $f) (Join-Path $new "plugin\$f") }
    Copy-Verified (Join-Path $Source 'desktop\plugin.js') (Join-Path $new 'page\plugin.js')
    foreach ($pair in @(@('page', $desk), @('plugin', $dst))) {
        New-Item -ItemType Directory -Force -Path (Split-Path $pair[1] -Parent) | Out-Null
        # Copied, not moved: moved files would keep the backup folder's permissions. New-Item fails if it exists by now.
        New-Item -ItemType Directory -Path $pair[1] | Out-Null
        $placed += $pair[1]
        Copy-Folder (Join-Path $new $pair[0]) $pair[1]
    }
    Assert-Installed $dst $desk
    if ($cli -and $state -ne 'disabled') {
        $ran = $true
        $code = Invoke-Hermes $cli $h @('-p', 'default', 'plugins', 'enable', $Plugin)
        if ($code -ne 0) { throw "Hermes could not enable Agentic Workflow Headquarters (exit code $code)." }
        if ((Get-PluginState $h) -ne 'enabled') { throw 'Hermes reported success, but config.yaml does not list Agentic Workflow Headquarters as enabled.' }
    }
    $done = $true
} finally {
    if (-not $done) {
        foreach ($path in $placed) { Remove-Item -LiteralPath $path -Recurse -Force -ErrorAction Continue }
        $saved = Join-Path $backup 'config.yaml'
        $other = ''
        if ($ran -and (Get-Hash $config) -ne (Get-Hash $saved)) {
            # The backup is never copied over the file: somebody else may have changed it too. Only our own line is taken out.
            $got = if ($state -eq 'absent') { Remove-OwnEntry $config $saved } else { 'untouched' }
            if ($got -eq 'uncertain') { $other = 'unsure' }
            elseif ($got -ne 'removed') { $other = 'left' }
            elseif ((Get-Hash $config) -ne (Get-Hash $saved)) { $other = 'taken' }
            if ($other -ne 'unsure') { Remove-Item -LiteralPath "$saved.prepared" -Force -ErrorAction SilentlyContinue }
        }
        if ($other -eq 'unsure') {
            Write-Host 'INSTALL FAILED. config.yaml may be incomplete: writing it did not finish. Do not start Hermes before you have looked at it.'
            Write-Host "How it was before: $saved"
            Write-Host "What it was meant to become: $saved.prepared"
        } elseif ($other -eq 'left') {
            Write-Host "INSTALL FAILED. config.yaml was left as it is now, because it cannot be proven what is safe to undo. How it was before: $saved"
            Write-Host 'To take only Agentic Workflow Headquarters out of it: close Hermes, copy config.yaml somewhere safe, and under plugins: and enabled: remove the line - agentic-workflow-hq, or, in a list like [a, b], only that name. Keep the other names.'
            Write-Host 'If nothing is left under enabled:, write enabled: []'
        } elseif ($other) {
            Write-Host "INSTALL FAILED. Only the setting of Agentic Workflow Headquarters was taken out of config.yaml, and other changes were kept. How it was before: $saved"
        }
        if ($other) { Write-Host 'Do not copy the whole backup back over config.yaml: newer changes would be lost.' }
        if ((Get-Entry $dst) -or (Get-Entry $desk)) { Write-Host "INSTALL FAILED, and not everything could be put back. Your config.yaml is saved in $backup" }
        elseif (-not $other) {
            Remove-Item -LiteralPath $backup -Recurse -Force -ErrorAction Continue
            Write-Host 'INSTALL FAILED. Everything was put back as it was.'
        }
    }
}
Remove-Item -LiteralPath (Join-Path $backup 'new') -Recurse -Force -ErrorAction SilentlyContinue

"Installed Agentic Workflow Headquarters $(Get-Version $Source) in $h"
$RuntimeFiles | ForEach-Object { "  plugins\$Plugin\$_" }
"  desktop-plugins\$Plugin\plugin.js"
"config.yaml as it was before: $backup (it can hold keys; delete it once all is well)"
if ($state -eq 'disabled') { 'Agentic Workflow Headquarters is marked as disabled in your config.yaml, and stays that way. To switch it on: hermes -p default plugins enable agentic-workflow-hq' }
elseif (-not $cli) { 'NOT SWITCHED ON YET. Run: hermes -p default plugins enable agentic-workflow-hq' }
'Restart Hermes to load it.'
'INSTALL-DONE'
