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

node .\scripts\yaz-kimlik.js
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$busy = Get-NetTCPConnection -LocalPort 4577 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique
if ($busy) {
  Write-Output "4577 portu zaten dinleniyor. PID: $($busy -join ', '). Once bu sureci kapatin. Ikinci baslatma gunluk dosyasini acamaz."
  exit 1
}

while ($true) {
  Import-SahneEnv
  node server\index.js *>> .\logs\node.log
  Start-Sleep -Seconds 3
}
