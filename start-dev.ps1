$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
Set-Location $root

# If node_modules exists but key packages are missing, the previous npm install
# was interrupted. Clean it and reinstall instead of trusting the directory.
function Test-Deps {
    if (-not (Test-Path 'node_modules')) { return $false }
    foreach ($pkg in @('playwright', 'react', '@modelcontextprotocol/sdk')) {
        if (-not (Test-Path (Join-Path 'node_modules' $pkg))) { return $false }
    }
    return $true
}

if (-not (Test-Deps)) {
    if (Test-Path 'node_modules') {
        Write-Host 'Dependencies incomplete, cleaning node_modules and reinstalling...'
        Remove-Item 'node_modules' -Recurse -Force
    }
    npm install
}
# npm install only installs the playwright package; the browser binary comes from
# `playwright install chromium`. Check once and download only if missing.
$browserCheck = @'
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
let p = '';
try { p = chromium.executablePath(); } catch {}
const ok = Boolean(p) ? existsSync(p) : false;
process.exit(ok ? 0 : 1);
'@
$checkFile = Join-Path $PSScriptRoot '_browser-check.mjs'
Set-Content -Path $checkFile -Value $browserCheck -Encoding ascii
node $checkFile
$browserMissing = $LASTEXITCODE -ne 0
Remove-Item $checkFile -Force -ErrorAction SilentlyContinue
if ($browserMissing) {
    Write-Host 'Chromium not found, downloading (this may take a few minutes)...'
    npx playwright install chromium
} else {
    Write-Host 'Chromium ready.'
}

Write-Host 'Workbench: http://127.0.0.1:5173   Backend: http://127.0.0.1:3000'
npm run seed
npm exec concurrently --yes -- -k -n api,web "npm run dev" "npm exec vite -- --host 127.0.0.1 --port 5173"
