$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
Set-Location $root
if (-not (Test-Path 'node_modules')) { npm install }
Write-Host '请先执行一次：npx playwright install chromium'
Write-Host '工作台：http://127.0.0.1:5173  后端：http://127.0.0.1:3000'
npm run seed
npm exec concurrently --yes -- -k -n api,web "npm run dev" "npm exec vite -- --host 127.0.0.1 --port 5173"
