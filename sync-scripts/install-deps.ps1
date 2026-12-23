$ErrorActionPreference = 'Stop'
try {
    [Console]::InputEncoding  = [System.Text.UTF8Encoding]::new($false)
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $OutputEncoding           = [System.Text.UTF8Encoding]::new($false)
} catch {}

$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

Write-Host '========================================'
Write-Host '   Aurora Launcher 首次环境依赖安装'
Write-Host '========================================'
Write-Host ''

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    Write-Host '[错误] 未检测到 Node.js / npm，请先安装 Node.js 20+ 后重试。' -ForegroundColor Red
    Read-Host '按回车键关闭窗口' | Out-Null
    exit 1
}

Write-Host '[1/2] 正在安装依赖 (npm install)...'
npm install

$electronExe = Join-Path $RootDir 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path $electronExe)) {
    Write-Host '[2/2] 正在补全 Electron 二进制文件...'
    $zipPath = (node -e "const { downloadArtifact } = require('@electron/get'); const pkg = require('./node_modules/electron/package.json'); downloadArtifact({ version: pkg.version, artifactName: 'electron', platform: 'win32', arch: 'x64' }).then(p => console.log(p));").Trim()
    if (-not $zipPath -or -not (Test-Path $zipPath)) {
        Write-Host '[错误] Electron 下载失败，请检查网络连接。' -ForegroundColor Red
        Read-Host '按回车键关闭窗口' | Out-Null
        exit 1
    }
    $distDir = Join-Path $RootDir 'node_modules\electron\dist'
    if (Test-Path $distDir) { Remove-Item -Recurse -Force $distDir }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::ExtractToDirectory($zipPath, $distDir)
    Set-Content -LiteralPath (Join-Path $RootDir 'node_modules\electron\path.txt') -Value 'electron.exe' -NoNewline -Encoding Ascii
}

if (Test-Path $electronExe) {
    Write-Host ''
    Write-Host '[完成] 依赖已就绪！现在可以双击「创建桌面快捷方式.vbs」或「启动 Aurora Launcher.vbs」。' -ForegroundColor Green
} else {
    Write-Host '[错误] 未能生成 electron.exe，请检查上方输出。' -ForegroundColor Red
}
Read-Host '按回车键关闭窗口' | Out-Null