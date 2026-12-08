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
# npm start runs prestart, which builds automatically when artifacts are missing.
npm run seed
npm start
