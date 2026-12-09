# Nightly backup for a Windows computer running Akery with Laragon's MySQL.
# The password, if any, goes in the login file given by -Cnf, never on the command line.
param(
  [string]$Bin = 'C:\laragon\bin\mysql\mysql-8.4.3-winx64\bin',
  [string]$Database = 'telaccount',
  [string]$Folder = "$env:USERPROFILE\AkeryBackups",
  [string]$Cnf = '',
  [int]$KeepDays = 30
)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Folder | Out-Null
$sql = Join-Path $Folder ("{0}-{1}.sql" -f $Database, (Get-Date -Format 'yyyyMMdd-HHmmss'))
$login = if ($Cnf) { "--defaults-extra-file=$Cnf" } else { '--user=root' }
& "$Bin\mysqldump.exe" $login --single-transaction --routines --triggers --hex-blob --set-gtid-purged=OFF "--result-file=$sql" $Database
if ($LASTEXITCODE -ne 0) { Remove-Item $sql -ErrorAction SilentlyContinue; throw 'The backup failed' }
Compress-Archive -Path $sql -DestinationPath "$sql.zip"
Remove-Item $sql
Get-ChildItem $Folder -Filter "$Database-*.sql.zip" | Where-Object LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) | Remove-Item
Write-Output "Saved $sql.zip"
