$ErrorActionPreference = 'Stop'
try {
    [Console]::InputEncoding  = [System.Text.UTF8Encoding]::new($false)
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $OutputEncoding           = [System.Text.UTF8Encoding]::new($false)
} catch {}

$RootDir = Split-Path -Parent $PSScriptRoot
$LaunchFull = Join-Path $RootDir 'launch.vbs'
$IconFull   = Join-Path $RootDir 'assets\icon.ico'
$DesktopDir = [Environment]::GetFolderPath('Desktop')
$LnkPath    = Join-Path $DesktopDir 'Aurora Launcher.lnk'

$shell = New-Object -ComObject WScript.Shell
$sc = $shell.CreateShortcut($LnkPath)
$sc.TargetPath = "$env:SystemRoot\System32\wscript.exe"
$sc.Arguments  = "`"$LaunchFull`""
$sc.WorkingDirectory = $RootDir
if (Test-Path $IconFull) {
    $sc.IconLocation = "$IconFull,0"
}
$sc.Description = 'Aurora Launcher'
$sc.Save()

Write-Host "[完成] 已在桌面创建快捷方式：$LnkPath" -ForegroundColor Green
Start-Sleep -Milliseconds 1500