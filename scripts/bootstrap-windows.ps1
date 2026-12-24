$ErrorActionPreference = 'Stop'

$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

$NodeVersion = '22.14.0'
$RuntimeDir = Join-Path $RootDir '.runtime'
$LocalNodeDir = Join-Path $RuntimeDir 'node'
$LocalNodeExe = Join-Path $LocalNodeDir 'node.exe'

function Get-NodeMajorVersion([string]$NodeBin) {
  try {
    $v = (& $NodeBin -v 2>$null).Trim()
    if ($v -match '^v(\d+)\.') { return [int]$Matches[1] }
  } catch {}
  return 0
}

Write-Host '[1/4] Checking Node.js (>= 20) prerequisite...' -ForegroundColor Cyan

$NodeBin = $null
if (Test-Path $LocalNodeExe) {
  if ((Get-NodeMajorVersion $LocalNodeExe) -ge 20) {
    $NodeBin = $LocalNodeExe
    $env:PATH = "$LocalNodeDir;$env:PATH"
  }
}

if (-not $NodeBin) {
  $sysNode = Get-Command node -ErrorAction SilentlyContinue
  if ($sysNode -and (Get-NodeMajorVersion $sysNode.Source) -ge 20) {
    $NodeBin = $sysNode.Source
  }
}

if (-not $NodeBin) {
  Write-Host "  Node.js 20+ not found on this PC. Downloading portable Node.js v$NodeVersion LTS (no admin rights required)..." -ForegroundColor Yellow
  New-Item -ItemType Directory -Force -Path $RuntimeDir | Out-Null
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
  $zipName = "node-v$NodeVersion-win-$arch.zip"
  $url = "https://nodejs.org/dist/v$NodeVersion/$zipName"
  $zipPath = Join-Path $RuntimeDir $zipName

  Invoke-WebRequest -Uri $url -OutFile $zipPath -UseBasicParsing
  Write-Host '  Extracting portable Node.js runtime...' -ForegroundColor Yellow
  Expand-Archive -Path $zipPath -DestinationPath $RuntimeDir -Force
  Remove-Item $zipPath -Force -ErrorAction SilentlyContinue

  $extracted = Join-Path $RuntimeDir "node-v$NodeVersion-win-$arch"
  if (Test-Path $LocalNodeDir) { Remove-Item $LocalNodeDir -Recurse -Force }
  Rename-Item -Path $extracted -NewName 'node'
  $NodeBin = $LocalNodeExe
  $env:PATH = "$LocalNodeDir;$env:PATH"
}

$nodeVerText = (& $NodeBin -v).Trim()
Write-Host "  [GREEN] Node.js ready ($nodeVerText)" -ForegroundColor Green

# 2. Ensure .env exists (copy from .env.example if absent)
$envFile = Join-Path $RootDir '.env'
$envExample = Join-Path $RootDir '.env.example'
if (-not (Test-Path $envFile) -and (Test-Path $envExample)) {
  Copy-Item $envExample $envFile
  Write-Host '  [GREEN] Created default .env from .env.example (optional AI keys can be edited anytime).' -ForegroundColor Green
}

# 3. Auto-install npm dependencies if node_modules is missing or package.json changed
Write-Host '[2/4] Checking project dependencies (node_modules)...' -ForegroundColor Cyan
$stampFile = Join-Path $RootDir 'node_modules\.atlas-installed'
$pkgFile = Join-Path $RootDir 'package.json'
$needsInstall = $true
if ((Test-Path $stampFile) -and (Test-Path (Join-Path $RootDir 'node_modules\.bin\tsx.cmd'))) {
  if ((Get-Item $stampFile).LastWriteTimeUtc -ge (Get-Item $pkgFile).LastWriteTimeUtc) {
    $needsInstall = $false
  }
}

if ($needsInstall) {
  Write-Host '  Installing packages via npm install (first launch takes ~30-60s)...' -ForegroundColor Yellow
  & npm install --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) {
    Write-Host '  [RED] npm install failed. Check your internet connection and retry.' -ForegroundColor Red
    exit 1
  }
  Set-Content -Path $stampFile -Value (Get-Date).ToString('o')
}
Write-Host '  [GREEN] Dependencies installed and verified.' -ForegroundColor Green

# 4. Run Smart Launcher + Live Backend/Frontend Greenlight Checker + Auto-Open Browser
Write-Host '[3/4] Starting Studio Server & Running Greenlight Diagnostics...' -ForegroundColor Cyan
& $NodeBin (Join-Path $RootDir 'scripts\launch-and-check.mjs')
exit $LASTEXITCODE
