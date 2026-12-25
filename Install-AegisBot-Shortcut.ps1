param([string]$ShortcutDirectory = [Environment]::GetFolderPath('DesktopDirectory'))

$ErrorActionPreference = 'Stop'

$aegisPython = Join-Path $PSScriptRoot 'server\venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $aegisPython -PathType Leaf)) {
    $aegisPython = (Get-Command python.exe -CommandType Application).Source
}

if (-not $ShortcutDirectory) { throw 'Windows did not return a Desktop folder.' }
$aegisShortcutPath = Join-Path $ShortcutDirectory 'AegisBot Commands.lnk'
$aegisShell = New-Object -ComObject WScript.Shell
$aegisShortcut = $aegisShell.CreateShortcut($aegisShortcutPath)
$aegisShortcut.TargetPath = $aegisPython
$aegisShortcut.Arguments = '-B "' + (Join-Path $PSScriptRoot 'aegis_cli.py') + '" --prompt'
$aegisShortcut.WorkingDirectory = $PSScriptRoot
$aegisShortcut.Description = 'Open the local AegisBot command prompt'
$aegisShortcut.Hotkey = 'CTRL+ALT+J'
$aegisShortcut.Save()

$aegisSavedShortcut = $aegisShell.CreateShortcut($aegisShortcutPath)
if ($aegisSavedShortcut.TargetPath -ne $aegisPython -or
    $aegisSavedShortcut.Arguments -ne $aegisShortcut.Arguments -or
    $aegisSavedShortcut.Hotkey -notin @('Ctrl+Alt+J', 'Alt+Ctrl+J')) {
    throw 'The saved shortcut did not match the expected launcher.'
}
Write-Output "Installed $aegisShortcutPath (Ctrl+Alt+J)"
