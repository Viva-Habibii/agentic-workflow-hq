# Shared by install.ps1, update.ps1 and uninstall.ps1. Works in Windows PowerShell 5.1 and PowerShell 7.
# installer/common.sh is the same thing for macOS and Linux: a fix here goes there too.
Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'

$Plugin = 'agentic-workflow-hq'
# The only files that are ever installed.
$RuntimeFiles = '__init__.py', 'plugin.yaml', 'dashboard\manifest.json', 'dashboard\plugin_api.py', 'desktop\plugin.js', 'skills\agentic-brain\SKILL.md'
# Files that version 1.0.0 also copied. Update and uninstall clear them away.
$OldFiles = 'tests\fixtures.py', 'tests\serve.py', 'tests\test_api.py', 'tests\test_fixtures.py'
$Source = Join-Path (Split-Path $PSScriptRoot -Parent) $Plugin

function Get-Entry([string]$Path) {
    # The item itself, also when it is hidden or a link that leads nowhere. $null when there is nothing.
    try { Get-Item -LiteralPath $Path -Force -ErrorAction Stop } catch [System.Management.Automation.ItemNotFoundException] { $null }
}

function Assert-Plain([string]$Path, [string]$Kind) {
    # Stops unless $Path is an ordinary folder or file, or, when $Kind ends in ?, missing.
    $item = Get-Entry $Path
    if (-not $item) {
        if ($Kind.EndsWith('?')) { return }
        throw "Not found: $Path"
    }
    if ($item.LinkType -in 'SymbolicLink', 'Junction') { throw "This is a link to another place, so it is left alone: $Path" }
    if ($item.PSIsContainer -ne $Kind.StartsWith('folder')) { throw "Expected a $($Kind.TrimEnd('?')) here: $Path" }
}

function Assert-PlainTree([string]$Path) {
    # Every folder and file below $Path, without ever walking through a link.
    foreach ($item in Get-ChildItem -LiteralPath $Path -Force) {
        if ($item.LinkType -in 'SymbolicLink', 'Junction') { throw "This is a link to another place, so it is left alone: $($item.FullName)" }
        if ($item.PSIsContainer) { Assert-PlainTree $item.FullName }
    }
}

function Resolve-HermesHome {
    if ($env:HERMES_HOME) { $path = $env:HERMES_HOME }
    else {
        $base = $env:LOCALAPPDATA
        if (-not $base) { $base = Join-Path $env:USERPROFILE 'AppData\Local' }
        $path = Join-Path $base "hermes$env:HERMES_DATA_DIR_SUFFIX"
    }
    $path = $path.Replace('/', '\')
    # Checked as text first, so a network path is never contacted.
    if ($path -notmatch '^[A-Za-z]:\\' -or $path -match '(^|\\)\.\.(\\|$)') { throw "The Hermes home must be a full path on a local drive: $path" }
    if ([IO.DriveInfo]::new($path.Substring(0, 1)).DriveType -eq 'Network') { throw "The Hermes home is on a network drive, which is not supported: $path" }
    $path = $path.TrimEnd('\')
    # A named profile lives in <root>\profiles\<name>; plugins live in the root.
    $up = Split-Path $path -Parent
    if ($up -and (Split-Path $up -Leaf) -eq 'profiles' -and (Get-Entry (Join-Path (Split-Path $up -Parent) 'config.yaml'))) { $path = Split-Path $up -Parent }
    for ($p = $path; $p -and (Split-Path $p -Parent); $p = Split-Path $p -Parent) { Assert-Plain $p 'folder' }
    try { Assert-Plain (Join-Path $path 'config.yaml') 'file' }
    catch { throw "$_`nThat does not look like a Hermes home that has been set up. Start Hermes once, or set HERMES_HOME to the right folder." }
    foreach ($name in 'plugins', 'desktop-plugins', 'agentic-workflow-hq-backups') { Assert-Plain (Join-Path $path $name) 'folder?' }
    $path
}

function Resolve-HermesCommand([string]$HermesHome) {
    # HERMES_BIN, then the one that belongs to this home, then PATH. $null when there is none.
    if ($env:HERMES_BIN) {
        if (-not (Test-Path -LiteralPath $env:HERMES_BIN -PathType Leaf)) { throw "HERMES_BIN is not a file: $env:HERMES_BIN" }
        return $env:HERMES_BIN
    }
    foreach ($name in 'hermes.exe', 'hermes.cmd') {
        $path = Join-Path $HermesHome "bin\$name"
        if (Test-Path -LiteralPath $path -PathType Leaf) { return $path }
    }
    $found = Get-Command hermes -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found) { $found.Source }
}

function Invoke-Hermes([string]$Command, [string]$HermesHome, [string[]]$Arguments) {
    # Runs the command for this Hermes home and returns its exit code.
    $before = $env:HERMES_HOME
    $ErrorActionPreference = 'Continue'  # text on the error stream is not a failure, the exit code is
    try {
        $env:HERMES_HOME = $HermesHome
        $global:LASTEXITCODE = 1
        & $Command @Arguments | Out-Host
        $global:LASTEXITCODE
    } catch { Write-Host "$_"; 1 }
    finally { $env:HERMES_HOME = $before }
}

function Test-HermesCommand([string]$Command, [string]$HermesHome) {
    if ((Invoke-Hermes $Command $HermesHome @('--version')) -ne 0) { throw "The Hermes command does not work: $Command`nNothing was changed." }
}

function Get-PluginState([string]$HermesHome, [string]$Name = $Plugin, [string]$File = '') {
    # enabled, disabled, absent or unclear, from the plugins: section of config.yaml. A [..] list is only read when it is simple
    # names and then at most a comment; any other one is unclear.
    $item = '([A-Za-z0-9_./-]+|"[^\]\[,"''#\\]*"|''[^\]\[,"''#]*'')'
    $flow = "^\[ *($item( *, *$item)* *,? *)?\]([ \t]+#.*)?[ \t]*`$"
    $odd = $false
    $lists = @{ enabled = @(); disabled = @() }
    $inside = $false; $list = $null; $keyIndent = -1
    if (-not $File) { $File = Join-Path $HermesHome 'config.yaml' }
    foreach ($line in [IO.File]::ReadAllLines($File)) {
        if ($line -match '^\s*(#|$)') { continue }
        if ($line -match '^\S') { $inside = $line -cmatch '^plugins:\s*(#.*)?$'; $list = $null; $keyIndent = -1; continue }
        if (-not $inside) { continue }
        $indent = $line.Length - $line.TrimStart().Length
        if ($line -match '^\s+-\s*(.+?)\s*$') {
            if ($list -and $indent -ge $keyIndent) { $lists[$list] += ($Matches[1] -replace '\s+#.*$').Trim("'", '"') }
            continue
        }
        if ($keyIndent -lt 0) { $keyIndent = $indent }
        if ($indent -gt $keyIndent) { continue }
        $list = $null
        if ($line -cmatch '^\s+(enabled|disabled):\s*(.*?)\s*$') {
            $list = $Matches[1]
            $value = $Matches[2]
            if ($value.StartsWith('[')) {
                if ($value -cmatch $flow) { $lists[$list] += @($value.Substring(1, $value.IndexOf(']') - 1) -split ',' | ForEach-Object { $_.Trim().Trim("'", '"') }) }
                else { $odd = $true }
                $list = $null
            }
        }
    }
    if ($lists.disabled -ccontains $Name) { 'disabled' } elseif ($odd) { 'unclear' } elseif ($lists.enabled -ccontains $Name) { 'enabled' } else { 'absent' }
}

function Test-PluginsUnclear([string]$HermesHome) {
    # $true when the plugins: section is written in a way that Get-PluginState cannot be trusted with.
    # [..] lists are judged by Get-PluginState itself.
    $inside = $false; $key = -1; $once = @{}
    foreach ($line in [IO.File]::ReadAllLines((Join-Path $HermesHome 'config.yaml'))) {
        if ($line -match '^[ \t]*(#|$)') { continue }
        if ($line -match '^[^ \t]') {
            $inside = $false; $key = -1
            if ($line -cmatch '^["'']?plugins["'']?[ \t]*:') {
                if ($once['plugins']) { return $true }  # written twice: YAML goes by the last one
                $once['plugins'] = $true
                if ($line -cmatch '^plugins:[ \t]*(#.*)?$') { $inside = $true }
                elseif ($line -cnotmatch '^plugins:[ \t]*(\{\}|null|~)[ \t]*(#.*)?$') { return $true }
            }
            continue
        }
        if (-not $inside) { continue }
        if ($line -match '^ *\t') { return $true }
        $text = $line.TrimStart(' '); $indent = $line.Length - $text.Length
        if ($text.StartsWith('-')) { continue }
        if ($key -lt 0) { $key = $indent }
        if ($indent -gt $key) { continue }
        if ($text -cmatch '^["''](enabled|disabled)') { return $true }
        if ($text -cmatch '^(enabled|disabled)[ \t]*:') { if ($once[$Matches[1]]) { return $true }; $once[$Matches[1]] = $true }
        if ($text -cmatch '^(enabled|disabled)[ \t]*:' -and $text -cnotmatch '^(enabled|disabled):[ \t]*(\[.*|null|~)?[ \t]*(#.*)?$') { return $true }
    }
    $false
}

function Get-OwnState([string]$HermesHome) {
    # Get-PluginState, but "unclear" when the plugins: section cannot be read and the file names this plugin: it may say it is off.
    # A file without the name cannot say that, so an odd section there does not stop anything.
    $state = Get-PluginState $HermesHome
    $named = [IO.File]::ReadAllText((Join-Path $HermesHome 'config.yaml')).Contains($Plugin)
    if ($state -ne 'disabled' -and $named -and (Test-PluginsUnclear $HermesHome)) { 'unclear' } else { $state }
}

function Protect-Folder([string]$Path) {
    # Only you, administrators and the system. Whatever the folder above it hands down is cut off.
    $me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    & "$env:SystemRoot\System32\icacls.exe" $Path /inheritance:r /grant:r "*${me}:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' /remove:g '*S-1-3-4' /Q | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not protect the backup folder: $Path" }
}

function Get-Readers([string]$Path) {
    # Everyone named in the folder's permissions, as security identifiers.
    $folder = [IO.DirectoryInfo]::new($Path)
    $acl = if ($PSVersionTable.PSVersion.Major -ge 6) { [IO.FileSystemAclExtensions]::GetAccessControl($folder, 'Access') } else { $folder.GetAccessControl('Access') }
    $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]) | ForEach-Object { $_.IdentityReference.Value }
}

function New-BackupFolder([string]$HermesHome) {
    # config.yaml can hold keys, so the folder of this run is protected by itself and looked at before anything goes in:
    # the folder around it may have been there already, with permissions of its own.
    $all = Join-Path $HermesHome 'agentic-workflow-hq-backups'
    New-Item -ItemType Directory -Force -Path $all | Out-Null
    Protect-Folder $all
    $path = Join-Path $all ((Get-Date -Format 'yyyyMMdd-HHmmss-fff') + "-$PID")
    New-Item -ItemType Directory -Path $path | Out-Null
    Protect-Folder $path
    $allowed = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value, 'S-1-5-18', 'S-1-5-32-544'
    if (@(Get-Readers $path | Where-Object { $_ -notin $allowed }).Count) { [IO.Directory]::Delete($path); throw "Others can open the backup folder, so nothing was saved or changed: $path" }
    $path
}

function Get-Hash([string]$Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash }

function Copy-Verified([string]$From, [string]$To) {
    New-Item -ItemType Directory -Force -Path (Split-Path $To -Parent) | Out-Null
    [IO.File]::Copy($From, $To)  # hidden files too; stops when there is a file already
    if ((Get-Hash $From) -ne (Get-Hash $To)) { throw "The copy does not match the original: $To" }
}

function Copy-Folder([string]$From, [string]$To) {
    # Every file, hidden ones too, each one checked. plugin.yaml goes last: without it a folder does not count as Agentic Workflow Headquarters,
    # so a copy that was cut off halfway is never taken for a finished one.
    New-Item -ItemType Directory -Force -Path (Split-Path $To -Parent) | Out-Null
    foreach ($f in (Get-RelativeFiles $From | Sort-Object { $_ -eq 'plugin.yaml' })) { Copy-Verified (Join-Path $From $f) (Join-Path $To $f) }
}

function Assert-Kept([string]$Old, [string]$Now, [string[]]$Files) {
    foreach ($f in $Files) {
        $there = Join-Path $Now $f
        if (-not (Get-Entry $there) -or (Get-Hash (Join-Path $Old $f)) -ne (Get-Hash $there)) { throw "Your own file did not come along: $f" }
    }
}

function Split-Bytes([byte[]]$Bytes) {
    # Lines with their ends, one character for each byte, so nothing gets converted.
    [regex]::Matches([Text.Encoding]::GetEncoding(28591).GetString($Bytes), '[^\n]*\n|[^\n]+$') | ForEach-Object { $_.Value }
}

function Write-InPlace($File, [byte[]]$Bytes) {
    # Over the old content, so the permissions stay.
    $File.Position = 0; $File.Write($Bytes, 0, $Bytes.Length); $File.SetLength($Bytes.Length)
}

function Remove-OwnEntry([string]$Path, [string]$Saved) {
    # Takes our one line out of plugins.enabled and leaves every other byte.
    # Returns removed, untouched (nothing written, as it cannot be proven) or uncertain (config.yaml may be incomplete).
    $writing = $false
    try {
        $latin = [Text.Encoding]::GetEncoding(28591)
        $seen = [IO.File]::ReadAllBytes($Path)
        $lines = @(Split-Bytes $seen)
        $inside = $false; $list = ''; $key = -1; $item = -1; $top = 0; $keys = @{ enabled = 0; disabled = 0 }; $ours = @(); $others = 0; $keyLine = -1
        for ($i = 0; $i -lt $lines.Count; $i++) {
            $line = $lines[$i] -replace '\r?\n$'
            if ($i -eq 0) { $line = $line -replace '^\xEF\xBB\xBF' }
            if ($line -match '^[ \t]*(#|$)') { continue }
            if ($line -match '^\S') {
                $inside = $false; $list = ''; $key = -1
                if ($line -match '^["'']?plugins["'']?\s*:') {
                    if ($line -cnotmatch '^plugins:\s*(#.*)?$') { return 'untouched' }
                    $inside = $true; $top++
                }
                continue
            }
            if (-not $inside) { continue }
            if ($line.Contains("`t")) { return 'untouched' }
            $text = $line.TrimStart(); $indent = $line.Length - $text.Length
            if ($key -lt 0) { $key = $indent }
            if ($indent -lt $key) { return 'untouched' }
            if ($text -match '^-( |$)') {
                if (-not $list) { continue }
                $value = ($text.Substring(1) -replace '\s+#.*$').Trim().Trim("'", '"')
                if ($list -eq 'disabled') { if ($value -ceq $Plugin) { return 'untouched' }; continue }
                if ($item -lt 0) { $item = $indent }
                if ($indent -ne $item -or $value -notmatch '^[A-Za-z0-9_./-]+$') { return 'untouched' }
                if ($value -ceq $Plugin) { $ours += $i } else { $others++ }
                continue
            }
            if ($indent -gt $key) { if ($list) { return 'untouched' }; continue }
            $list = ''
            if ($text -match '^["''](enabled|disabled)') { return 'untouched' }
            if ($text -cmatch '^(enabled|disabled):(.*)$') {
                $name = $Matches[1]; $rest = ($Matches[2] -replace '\s+#.*$').Trim(); $keys[$name]++
                if (-not $rest) { $list = $name; if ($name -eq 'enabled') { $keyLine = $i } }
                elseif ($name -eq 'enabled' -or $rest -notmatch '^\[.*\]$' -or @($rest.Trim('[', ']') -split ',' | ForEach-Object { $_.Trim().Trim("'", '"') }) -ccontains $Plugin) { return 'untouched' }
            }
        }
        if ($top -ne 1 -or $keys.enabled -ne 1 -or $keys.disabled -gt 1 -or $ours.Count -ne 1) { return 'untouched' }
        $edited = @($lines)
        if (-not $others) {
            # The list is empty without us. The backup has to show how it was: [] (that line comes back), or already empty.
            # A comment on the line as it is now, other than the old one, is somebody's newer text.
            $indent = $lines[$keyLine].Length - $lines[$keyLine].TrimStart(' ').Length
            $now = ($lines[$keyLine] -replace '^[^:]*:').Trim()
            $old = @(Split-Bytes ([IO.File]::ReadAllBytes($Saved)))
            $inside = $false; $under = $false; $more = $false; $bad = $false; $top = 0; $n = 0; $header = ''; $rest = ''; $child = -1
            for ($j = 0; $j -lt $old.Count; $j++) {
                $line = $old[$j] -replace '\r?\n$'
                if ($j -eq 0) { $line = $line -replace '^\xEF\xBB\xBF' }
                if ($line -match '^[ \t]*(#|$)') { continue }
                if ($line -match '^[^ \t]') {
                    $inside = $false; $under = $false
                    if ($line -cmatch '^["'']?plugins["'']?[ \t]*:') { $top++; $child = -1; if ($line -cmatch '^plugins:[ \t]*(#.*)?$') { $inside = $true } else { $bad = $true } }
                    continue
                }
                if (-not $inside) { continue }
                $text = $line.TrimStart(' '); $i = $line.Length - $text.Length
                if ($child -lt 0) { $child = $i }
                if ($under) { if ($i -gt $indent -or ($i -eq $indent -and $text.StartsWith('-'))) { $more = $true }; $under = $false }
                if ($i -eq $child -and $text -cmatch '^enabled:(.*)$') { $n++; $header = $line; $rest = $Matches[1].Trim(); $under = $true }
            }
            if ($bad -or $top -ne 1 -or $n -ne 1 -or $child -ne $indent) { return 'untouched' }
            if ($rest -match '^(#.*)?$') { if ($more) { return 'untouched' } }
            elseif ($rest -match '^\[\][ \t]*(#.*)?$') {
                $was = $rest -replace '^\[\][ \t]*'
                if ($now -and -not [string]::Equals($now, $was, 'Ordinal')) { return 'untouched' }
                $edited[$keyLine] = $header + [regex]::Match($lines[$keyLine], '\r?\n$').Value
            } else { return 'untouched' }
        }
        # The whole result, checked before it goes anywhere: what was saved of it, and that the plugin is off in it.
        $want = $latin.GetBytes(-join @(for ($j = 0; $j -lt $lines.Count; $j++) { if ($j -ne $ours[0]) { $edited[$j] } }))
        $edited[$ours[0]] = ''
        $bytes = $latin.GetBytes(-join $edited)
        $prepared = "$Saved.prepared"
        [IO.File]::WriteAllBytes($prepared, $bytes)
        $result = [Convert]::ToBase64String($want)
        if ([Convert]::ToBase64String([IO.File]::ReadAllBytes($prepared)) -cne $result) { return 'untouched' }
        if ((Get-PluginState '' $Plugin $prepared) -eq 'enabled') { return 'untouched' }
        $file = [IO.File]::Open($Path, 'Open', 'ReadWrite', 'None')
        try {
            # Looked at again. A change in the instant between looking and writing can still be lost.
            $there = [IO.MemoryStream]::new(); $file.CopyTo($there)
            if ([Convert]::ToBase64String($there.ToArray()) -cne [Convert]::ToBase64String($seen)) { return 'untouched' }
            $writing = $true
            Write-InPlace $file $bytes
        } finally { $file.Dispose() }
    } catch {
        Write-Host "$_"
        if (-not $writing) { return 'untouched' }
    }
    try { $after = [Convert]::ToBase64String([IO.File]::ReadAllBytes($Path)) } catch { return 'uncertain' }
    if ($after -ceq $result) { 'removed' } elseif ($after -ceq [Convert]::ToBase64String($seen)) { 'untouched' } else { 'uncertain' }
}

function Assert-Source {
    foreach ($f in $RuntimeFiles) { Assert-Plain (Join-Path $Source $f) 'file' }
    if (-not (Test-IsPlugin $Source)) { throw "This is not a complete Agentic Workflow Headquarters download: $Source" }
}

function Test-IsPlugin([string]$Folder) {
    $manifest = Join-Path $Folder 'plugin.yaml'
    (Test-Path -LiteralPath $manifest -PathType Leaf) -and [bool](Select-String -CaseSensitive -LiteralPath $manifest -Pattern '^name:\s*["'']?agentic-workflow-hq["'']?\s*$' -Quiet)
}

function Test-IsPage([string]$Folder) {
    $page = Join-Path $Folder 'plugin.js'
    (Test-Path -LiteralPath $page -PathType Leaf) -and [bool](Select-String -CaseSensitive -LiteralPath $page -Pattern "^\s*id: 'agentic-workflow-hq',\s*$" -Quiet)
}

function Get-Version([string]$Folder) {
    $m = Select-String -LiteralPath (Join-Path $Folder 'plugin.yaml') -Pattern '^version:\s*(\S+)' | Select-Object -First 1
    if ($m) { $m.Matches[0].Groups[1].Value } else { 'unknown' }
}

function Assert-Owned([string]$Dst, [string]$Desk) {
    # Both installed folders are ordinary folders and really Agentic Workflow Headquarters's.
    Assert-Plain $Dst 'folder?'; Assert-Plain $Desk 'folder?'
    # An update that was cut off (power, a closed window) cannot put anything back by itself.
    $saved = Get-ChildItem -Path (Join-Path ([WildcardPattern]::Escape((Split-Path (Split-Path $Dst -Parent) -Parent))) 'agentic-workflow-hq-backups\*\old-plugin') -Force -ErrorAction SilentlyContinue |
        Sort-Object FullName | Select-Object -Last 1
    $hint = if ($saved) { "`nIf an update was cut off: the version you had is in $($saved.Parent.FullName). Move old-plugin back to $Dst and old-page, if it is there, back to $Desk (first move away what is there now), then run the update again." }
    if (-not (Get-Entry $Dst)) { throw "Agentic Workflow Headquarters is not installed at $Dst. Nothing was changed.$hint" }
    Assert-PlainTree $Dst  # before anything in it is read
    if (-not (Test-IsPlugin $Dst)) { throw "This folder is not Agentic Workflow Headquarters, or not all of it, so it is left alone: $Dst$hint" }
    if (Get-Entry $Desk) {
        Assert-PlainTree $Desk
        if ((Get-Entry (Join-Path $Desk 'plugin.js')) -and -not (Test-IsPage $Desk)) { throw "This folder is not Agentic Workflow Headquarters's page, so it is left alone: $Desk" }
    }
}

function Get-RelativeFiles([string]$Folder) {
    Get-ChildItem -LiteralPath $Folder -Recurse -Force -File | ForEach-Object { $_.FullName.Substring($Folder.Length + 1) }
}

function Test-OurFile([string]$Relative) {
    ($Relative -in $RuntimeFiles) -or ($Relative -in $OldFiles) -or ($Relative -match '(^|\\)__pycache__\\[^\\]+\.pyc$')
}

function Assert-Installed([string]$Dst, [string]$Desk) {
    foreach ($f in $RuntimeFiles) {
        if ((Get-Hash (Join-Path $Source $f)) -ne (Get-Hash (Join-Path $Dst $f))) { throw "The installed file does not match: $f" }
    }
    if ((Get-Hash (Join-Path $Source 'desktop\plugin.js')) -ne (Get-Hash (Join-Path $Desk 'plugin.js'))) { throw 'The installed page does not match.' }
}
