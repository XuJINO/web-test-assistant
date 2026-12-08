$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
Set-Location $root
$existing = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host 'Service already running: http://127.0.0.1:3000'
    Write-Host 'Stop the original service before restarting; do not kill unrelated Node processes.'
    exit 0
}

# If node_modules exists but key packages are missing, the previous npm install
# was interrupted. Clean it and reinstall instead of trusting the directory.
function Test-Deps {
    if (-not (Test-Path 'node_modules')) { return $false }
    foreach ($pkg in @('playwright', 'vue', '@modelcontextprotocol/sdk')) {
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
if (-not (Test-Path 'dist')) { npm run build }
if (-not (Test-Path 'dist-server/server/index.js')) { npm run build }
npm run seed
npm start
