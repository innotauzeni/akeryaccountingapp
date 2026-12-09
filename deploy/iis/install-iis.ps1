# Puts Akery Accounting on IIS, and updates it when run again. Run in an ADMINISTRATOR PowerShell:
#   .\install-iis.ps1 -Jar ..\..\backend\target\accounting-0.0.1-SNAPSHOT.jar -Web ..\..\frontend\dist\frontend\browser -HostName accounts.example.co.zw
# .\install-iis.ps1 -Check   only reports what is missing; it changes nothing and needs no administrator rights.
#
# What it sets up: the Java application runs from C:\akery as a scheduled task that starts with Windows and restarts
# if it stops; IIS serves the web pages and passes /api to it (see web.config).
param(
  [string]$Jar = '',
  [string]$Web = '',
  [string]$SiteName = 'Akery',
  [int]$Port = 80,
  [string]$HostName = '',
  [string]$Root = 'C:\inetpub\akery',
  [string]$AppHome = 'C:\akery',
  [string]$Java = '',
  [switch]$Check
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$problems = New-Object System.Collections.Generic.List[string]
function Say($ok, $text) { if ($ok) { Write-Host "  OK       $text" -ForegroundColor Green } else { Write-Host "  MISSING  $text" -ForegroundColor Red; $problems.Add($text) } }

Write-Host 'Checking this computer'
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $Check) { Say $admin 'Run this in an Administrator PowerShell' }
Say ($null -ne (Get-Service W3SVC -ErrorAction SilentlyContinue)) 'IIS is installed (Windows features > Internet Information Services)'
$inet = Join-Path $env:windir 'System32\inetsrv'
Say (Test-Path (Join-Path $inet 'rewrite.dll')) 'IIS URL Rewrite module: https://www.iis.net/downloads/microsoft/url-rewrite'
Say (Test-Path (Join-Path $env:ProgramFiles 'IIS\Application Request Routing\requestRouter.dll')) 'IIS Application Request Routing (ARR): https://www.iis.net/downloads/microsoft/application-request-routing'

if (-not $Java) {
  if ($env:JAVA_HOME -and (Test-Path "$env:JAVA_HOME\bin\java.exe")) { $Java = "$env:JAVA_HOME\bin\java.exe" }
  elseif (Get-Command java -ErrorAction SilentlyContinue) { $Java = (Get-Command java).Source }
}
$javaOk = $false
if ($Java -and (Test-Path $Java)) {
  $text = (& cmd /c "`"$Java`" -version 2>&1" | Out-String)
  if ($text -match 'version "(\d+)') { $javaOk = [int]$Matches[1] -ge 25 }
}
Say $javaOk 'Java 25 or newer (for example Eclipse Temurin). Use -Java to give the path to java.exe'
if (-not $Check) {
  Say ($Jar -and (Test-Path $Jar)) 'The application file: -Jar path\to\accounting-0.0.1-SNAPSHOT.jar'
  Say ($Web -and (Test-Path (Join-Path $Web 'index.html'))) 'The built web pages: -Web path\to\frontend\dist\...\browser (the folder holding index.html)'
}
if (Test-Path (Join-Path $AppHome 'config\application.yml')) { Write-Host "  OK       settings found in $AppHome\config\application.yml" -ForegroundColor Green }
else { Write-Host "  NOTE     no settings yet: $AppHome\config\application.yml (the first run creates a template to fill in)" -ForegroundColor Yellow }
$dump = Get-Command mysqldump -ErrorAction SilentlyContinue
if ($dump) { Write-Host "  OK       mysqldump for backups: $($dump.Source)" -ForegroundColor Green }
else { Write-Host '  NOTE     mysqldump is not on the PATH; set app.backup.mysqldump in application.yml or backups will fail' -ForegroundColor Yellow }

if ($Check) {
  if ($problems.Count) { Write-Host "`n$($problems.Count) thing(s) to fix before installing." -ForegroundColor Red } else { Write-Host "`nReady to install." -ForegroundColor Green }
  return
}
if ($problems.Count) { throw "Fix the $($problems.Count) missing item(s) above, then run again." }

# 1. The application's folder, and a settings template on the first run
foreach ($d in @('', 'config', 'logs', 'backups')) { New-Item -ItemType Directory -Force (Join-Path $AppHome $d) | Out-Null }
$settings = Join-Path $AppHome 'config\application.yml'
if (-not (Test-Path $settings)) {
  Copy-Item (Join-Path $here 'application.example.yml') $settings
  Write-Host "`nA settings template was created: $settings" -ForegroundColor Yellow
  Write-Host 'Open it, replace every CHANGE-ME (database, secrets, your owner login), save, and run this script again.' -ForegroundColor Yellow
  return
}
if ((Get-Content $settings -Raw) -match 'CHANGE-ME') { throw "$settings still contains CHANGE-ME. Fill it in first." }
# Only the administrators and the account the application runs as may read the settings file.
icacls $settings /inheritance:r /grant:r 'SYSTEM:(R)' 'Administrators:(F)' | Out-Null

# 2. Stop the old version, copy the new one, start it
$task = 'Akery Accounting'
if (Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process -Filter "Name = 'java.exe'" | Where-Object { $_.CommandLine -like '*accounting*.jar*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep -Seconds 2
Copy-Item $Jar (Join-Path $AppHome 'accounting.jar') -Force
$run = "/c cd /d `"$AppHome`" && `"$Java`" -Xmx1g -jar accounting.jar >> logs\app.log 2>&1"
$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument $run
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$options = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Principal $principal -Settings $options -Force | Out-Null
Start-ScheduledTask -TaskName $task
Write-Host "Application started as the scheduled task '$task'"

# 3. IIS: allow the proxy, and let web.config pass the https flag on
$appcmd = Join-Path $inet 'appcmd.exe'
& $appcmd set config -section:system.webServer/proxy /enabled:True /preserveHostHeader:False /commit:apphost | Out-Null
$vars = & $appcmd list config -section:system.webServer/rewrite/allowedServerVariables
if (-not ($vars -match 'HTTP_X_FORWARDED_PROTO')) {
  & $appcmd set config -section:system.webServer/rewrite/allowedServerVariables "/+[name='HTTP_X_FORWARDED_PROTO']" /commit:apphost | Out-Null
}

# 4. The pages, the application pool and the site
New-Item -ItemType Directory -Force (Join-Path $Root 'web') | Out-Null
robocopy $Web (Join-Path $Root 'web') /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw 'Copying the web pages failed' }
Copy-Item (Join-Path $here 'web.config') (Join-Path $Root 'web\web.config') -Force
Import-Module WebAdministration
if (-not (Test-Path "IIS:\AppPools\$SiteName")) { New-WebAppPool -Name $SiteName | Out-Null }
Set-ItemProperty "IIS:\AppPools\$SiteName" managedRuntimeVersion ''
if (-not (Get-Website -Name $SiteName -ErrorAction SilentlyContinue)) {
  $busy = Get-WebBinding -Port $Port | Where-Object { $_.bindingInformation -eq "*:${Port}:$HostName" }
  if ($busy) { Write-Host "Another IIS site already uses *:${Port}:$HostName (often 'Default Web Site'). Stop it or choose another -Port or -HostName." -ForegroundColor Yellow }
  New-Website -Name $SiteName -PhysicalPath (Join-Path $Root 'web') -ApplicationPool $SiteName -Port $Port -HostHeader $HostName | Out-Null
} else {
  Set-ItemProperty "IIS:\Sites\$SiteName" physicalPath (Join-Path $Root 'web')
}
icacls (Join-Path $Root 'web') /grant "IIS AppPool\${SiteName}:(OI)(CI)(RX)" | Out-Null
Start-Website -Name $SiteName -ErrorAction SilentlyContinue

# 5. Wait for the application, then ask for a page that needs sign-in: a 401 means IIS reached it
Write-Host 'Waiting for the application to start (up to 2 minutes)...'
$address = "http://localhost:$Port/api/me"
$headers = @{}
if ($HostName) { $headers['Host'] = $HostName }
$status = 0
for ($i = 0; $i -lt 40 -and $status -eq 0; $i++) {
  try { $r = Invoke-WebRequest $address -Headers $headers -UseBasicParsing -ErrorAction Stop; $status = [int]$r.StatusCode }
  catch { if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode } else { Start-Sleep -Seconds 3 } }
}
if ($status -eq 401) { Write-Host "`nDone. IIS reaches the application (answer 401 = sign in needed)." -ForegroundColor Green }
else { Write-Host "`nThe site answered $status instead of 401. Look at $AppHome\logs\app.log and the IIS and ARR setup." -ForegroundColor Red }
Write-Host "Open http://$(if ($HostName) { $HostName } else { 'localhost' }):$Port"
Write-Host 'For https, add a certificate (the free win-acme tool at https://www.win-acme.com does it) and an https binding to the site.'
