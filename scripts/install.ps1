# Installs or updates PESUmate+ (Windows). Run:
#   irm https://raw.githubusercontent.com/RealAdhi/pesumate-plus/main/scripts/install.ps1 | iex
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$url = 'https://github.com/RealAdhi/pesumate-plus/releases/latest/download/pesumate-plus.zip'
$dir = Join-Path $HOME 'PESUmatePlus'
$zip = Join-Path ([IO.Path]::GetTempPath()) 'pesumate-plus.zip'

Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
Expand-Archive -Path $zip -DestinationPath $dir -Force
Remove-Item $zip
try { Set-Clipboard -Value $dir } catch {}

Write-Host ''
Write-Host "PESUmate+ is in $dir" -ForegroundColor Green
Write-Host ''
Write-Host 'First time (one minute):'
Write-Host '  1. Open chrome://extensions in Chrome (or edge://extensions in Edge)'
Write-Host '  2. Turn on Developer mode'
Write-Host '  3. Click "Load unpacked", paste the folder path (already copied) and press Enter'
Write-Host ''
Write-Host 'Updating: press the reload arrow on the PESUmate+ card, then refresh PESU Academy.'
