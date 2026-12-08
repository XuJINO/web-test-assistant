$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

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

# npm install only installs the playwright package; the browser binary is
# downloaded separately by `playwright install chromium`. Without it, test
# execution fails at launch, so check and pull it once if missing.
# Note: this check script must live inside the project dir, otherwise node
# cannot resolve the playwright package from node_modules.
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
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Chromium not found, downloading (this may take a few minutes)...'
    npx playwright install chromium
} else {
    Write-Host 'Chromium ready.'
}
Remove-Item $checkFile -Force -ErrorAction SilentlyContinue

# npm start runs prestart, which builds automatically when artifacts are missing.
npm run seed
npm start
