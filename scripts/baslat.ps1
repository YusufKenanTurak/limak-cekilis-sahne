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

function Import-SahneEnv {
  $file = Join-Path (Get-Location) 'data\veritabani.env'
  if (-not (Test-Path -LiteralPath $file)) { return }
  Get-Content -LiteralPath $file | ForEach-Object {
    $line = $_.Trim()
    if (-not $line -or $line.StartsWith('#')) { return }
    $i = $line.IndexOf('=')
    if ($i -lt 1) { return }
    Set-Item -Path ('Env:' + $line.Substring(0, $i).Trim()) -Value $line.Substring($i + 1).Trim()
  }
}

while ($true) {
  Import-SahneEnv
  node server\index.js *>> .\logs\node.log
  Start-Sleep -Seconds 3
}
