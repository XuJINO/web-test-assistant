$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
Set-Location $root
$existing = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host '服务已在运行：http://127.0.0.1:3000'
    Write-Host '如需重启，请先停止原服务；不要盲目结束其他Node进程。'
    exit 0
}
if (-not (Test-Path 'node_modules')) { npm install }
if (-not (Test-Path 'dist')) { npm run build }
if (-not (Test-Path 'dist-server/server/index.js')) { npm run build }
npm run seed
npm start
