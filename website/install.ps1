# 波比萌宠 · BubbiPet Windows 一键安装脚本 (纯原生 Rust · 免 .NET / 免环境)
# 用法: irm https://bubbipet.pages.dev/install.ps1 | iex
$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "  ================================================" -ForegroundColor Yellow
Write-Host "    波比萌宠 · BubbiPet  (纯原生 Rust 3D 桌面萌宠)" -ForegroundColor Cyan
Write-Host "    零 .NET 依赖 · 3.45 MB 单文件 · 自动创建桌面图标" -ForegroundColor Gray
Write-Host "  ================================================" -ForegroundColor Yellow
Write-Host ""

$installDir = Join-Path $env:LOCALAPPDATA "BubbiPet"
New-Item -ItemType Directory -Force -Path $installDir | Out-Null
$exePath = Join-Path $installDir "BubbiPet-Windows-x64.exe"

# Stop running older instance cleanly if present
Get-Process -Name "BubbiPet", "bubbipet", "BubbiPet-Windows-x64" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 300

$urls = @(
    "https://bubbipet.pages.dev/downloads/BubbiPet-Windows-x64.exe",
    "https://github.com/2879966312/bubbipet/releases/latest/download/BubbiPet-Windows-x64.exe"
)

$downloaded = $false
foreach ($u in $urls) {
    try {
        Write-Host "[1/3] 正在下载最新版本: $u" -ForegroundColor White
        Invoke-WebRequest -Uri $u -OutFile $exePath -UseBasicParsing -TimeoutSec 60
        if ((Test-Path $exePath) -and ((Get-Item $exePath).Length -gt 500000)) {
            $downloaded = $true
            break
        }
    } catch {
        Write-Host "      当前线路不可用，自动切换备用线路..." -ForegroundColor DarkYellow
    }
}

if (-not $downloaded) {
    throw "下载失败，请手动访问 https://bubbipet.pages.dev/ 或 https://github.com/2879966312/bubbipet/releases/latest 下载。"
}

# Create Desktop shortcut
Write-Host "[2/3] 正在创建桌面快捷方式..." -ForegroundColor White
try {
    $desktop = [Environment]::GetFolderPath("Desktop")
    $lnkPath = Join-Path $desktop "波比萌宠 BubbiPet.lnk"
    $wsh = New-Object -ComObject WScript.Shell
    $sc = $wsh.CreateShortcut($lnkPath)
    $sc.TargetPath = $exePath
    $sc.WorkingDirectory = $installDir
    $sc.Description = "波比萌宠 · BubbiPet 3D 桌面萌宠工坊"
    $sc.Save()
} catch {
    Write-Host "      (跳过快捷方式创建，可直接运行 $exePath)" -ForegroundColor DarkGray
}

Write-Host "[3/3] 正在启动波比萌宠 BubbiPet..." -ForegroundColor Green
Start-Process -FilePath $exePath -WorkingDirectory $installDir

Write-Host ""
Write-Host "  安装并启动完成！小猫已来到你的桌面。" -ForegroundColor Green
Write-Host "  官网 & 3D 在线试玩: https://bubbipet.pages.dev/" -ForegroundColor Cyan
Write-Host "  GitHub 发布页:      https://github.com/2879966312/bubbipet" -ForegroundColor Cyan
Write-Host ""
