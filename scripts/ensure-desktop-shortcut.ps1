$ErrorActionPreference = 'Stop'

$repoDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$exePath = Join-Path $repoDir 'src-tauri\target\release\math-playground.exe'
$iconPath = Join-Path $repoDir 'src-tauri\icons\icon.ico'
$desktopDir = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktopDir 'Math Playground.lnk'

if (-not (Test-Path $exePath)) {
  throw "Executable not found: $exePath"
}

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $exePath
$shortcut.WorkingDirectory = $repoDir
$shortcut.IconLocation = "$iconPath,0"
$shortcut.Description = 'Math Playground — Infinite Mathematical Whiteboard'
$shortcut.Save()

# Tell Windows Explorer to refresh desktop icon cache immediately
$shell32 = Add-Type -MemberDefinition @'
[DllImport("shell32.dll")]
public static extern void SHChangeNotify(int eventId, int flags, IntPtr item1, IntPtr item2);
'@ -Name 'ShellNotify' -Namespace 'MathPlayground' -PassThru
$shell32::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)

Write-Host "Desktop shortcut ensured: $shortcutPath -> $exePath (icon: $iconPath)"
