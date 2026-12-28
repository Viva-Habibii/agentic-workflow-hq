# Switches Agentic Workflow Headquarters off and removes its own files. Files it does not know are left where they are.
# -FilesOnly removes the files without running the hermes command.
param([switch]$FilesOnly)
. (Join-Path $PSScriptRoot 'installer\common.ps1')

$h = Resolve-HermesHome
$dst = Join-Path $h "plugins\$Plugin"
$desk = Join-Path $h "desktop-plugins\$Plugin"
Assert-Owned $dst $desk

# Everything that will go is listed before anything changes. plugin.yaml goes last: as long as it is there, this can be run again.
$remove = @()
if (Get-Entry $desk) {
    # Hermes's own note that this page belongs to the plugin.
    $marker = Join-Path $desk '.hermes-package.json'
    if (Get-Entry $marker) {
        $owner = $null
        try { $owner = ([IO.File]::ReadAllText($marker) | ConvertFrom-Json).package } catch { $owner = $null }
        if ($owner -ceq $Plugin) { $remove += $marker }
    }
    if (Get-Entry (Join-Path $desk 'plugin.js')) { $remove += Join-Path $desk 'plugin.js' }
}
$remove += @(Get-RelativeFiles $dst | Where-Object { Test-OurFile $_ } | Sort-Object { $_ -eq 'plugin.yaml' } | ForEach-Object { Join-Path $dst $_ })

if ((Get-OwnState $h) -in 'enabled', 'unclear') {
    if ($FilesOnly) { 'Agentic Workflow Headquarters is still listed as enabled in config.yaml. Once its files are gone Hermes cannot switch it off by name. To clear that: close Hermes, copy config.yaml somewhere safe, and under plugins: and enabled: remove the line - agentic-workflow-hq, or, in a list like [a, b], only that name. Keep the other names.' }
    else {
        $cli = Resolve-HermesCommand $h
        if (-not $cli) { throw 'The hermes command was not found, so Agentic Workflow Headquarters cannot be switched off. Set HERMES_BIN to its full path, or use -FilesOnly. Nothing was changed.' }
        $code = Invoke-Hermes $cli $h @('-p', 'default', 'plugins', 'disable', $Plugin)
        if ($code -ne 0 -or (Get-PluginState $h) -eq 'enabled') { throw "Hermes could not disable Agentic Workflow Headquarters (exit code $code). No files were removed." }
    }
}

foreach ($path in $remove) {
    try { Remove-Item -LiteralPath $path -Force }
    catch { throw "$_`nUNINSTALL STOPPED HALFWAY. Close Hermes and run this again to remove the rest." }
}
foreach ($folder in $dst, $desk) {
    if (-not (Get-Entry $folder)) { continue }
    # Empty folders only, deepest first.
    $dirs = @(Get-ChildItem -LiteralPath $folder -Recurse -Force -Directory | ForEach-Object { $_.FullName }) + $folder
    foreach ($d in ($dirs | Sort-Object Length -Descending)) { if (-not @(Get-ChildItem -LiteralPath $d -Force).Count) { [IO.Directory]::Delete($d) } }
    if (Get-Entry $folder) { "Left in place, because Agentic Workflow Headquarters did not put it there:"; Get-RelativeFiles $folder | ForEach-Object { "  $(Join-Path $folder $_)" } }
}
$saved = Join-Path $h 'agentic-workflow-hq-backups'
if (Get-Entry $saved) { 'Backups are still there. They can hold keys from your config.yaml; delete them when you no longer need them:'; "  $saved" }
'Restart Hermes to finish.'
'UNINSTALL-DONE'
