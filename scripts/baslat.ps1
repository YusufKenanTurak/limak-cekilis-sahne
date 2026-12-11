# 127.0.0.1:4577 dinler. IIS /cekilis-sahne yolunu buraya çevirir.
# 4545 portuna ve mevcut çekiliş sürecine dokunmaz.
$ErrorActionPreference = 'Continue'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$env:PUBLIC_PATH = '/cekilis-sahne'
$env:HOST = '127.0.0.1'
$env:PORT = '4577'
$env:COOKIE_SECURE = '1'
if (-not $env:RETENTION_DAYS) { $env:RETENTION_DAYS = '90' }
New-Item -ItemType Directory -Force -Path logs | Out-Null
while ($true) {
  node server\index.js *>> .\logs\node.log
  Start-Sleep -Seconds 3
}
