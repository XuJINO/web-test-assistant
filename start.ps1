$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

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
if (-not (Test-Path 'dist') -or -not (Test-Path 'dist-server/server/index.js')) { npm run build }
npm run seed
npm start
