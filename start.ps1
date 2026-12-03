$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path 'node_modules')) { npm install }
if (-not (Test-Path 'dist') -or -not (Test-Path 'dist-server/server/index.js')) { npm run build }
npm run seed
npm start
