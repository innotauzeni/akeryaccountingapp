# Installs Akery Accounting on a Windows Server with IIS, or updates it when run again. Run it in an ADMINISTRATOR PowerShell, from the folder it is in:
# A package made for one domain (it has a domain.txt) needs no -Domain; the examples below name it for a package that has none.
#     .\install-server.ps1 -Domain accounts.example.co.zw -CertThumbprint 0123ABCD...         (a certificate already on the server)
#     .\install-server.ps1 -Domain accounts.example.co.zw -PfxPath C:\certs\site.pfx          (a certificate file; it asks for its password)
#     .\install-server.ps1 -Domain accounts.example.co.zw                                      (http only for now; add https afterwards, see the guide)
#     .\install-server.ps1 -Domain accounts.example.co.zw -RequireHttps                        (after win-acme has made the https binding: redirects every visitor to https)
#     .\install-server.ps1 -Domain accounts.example.co.zw -Check                               (only reports what is missing; changes nothing)
#
# What it does: turns on IIS, installs the two Microsoft IIS modules that come with the package, checks Java, puts the settings in C:\akery\config,
# runs the application from C:\akery as a task that starts with Windows and restarts if it stops, serves the pages from IIS and passes /api to the
# application, opens ports 80 and 443 in the Windows firewall, and (with a certificate) serves https and sends every http visitor to it.
# It never touches the database: create that first with sql\01-create-database-and-user.sql.
param(
  [string]$Domain = '',
  [string]$CertThumbprint = '',
  [string]$PfxPath = '',
  [securestring]$PfxPassword,
  [string]$Java = '',
  [string]$SiteName = 'Akery',
  [string]$AppHome = 'C:\akery',
  [string]$WebRoot = 'C:\inetpub\akery',
  [switch]$ReplaceSettings,
  [switch]$RequireHttps,
  [switch]$Check
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$problems = New-Object System.Collections.Generic.List[string]
function Say($ok, $text) { if ($ok) { Write-Host "  OK       $text" -ForegroundColor Green } else { Write-Host "  MISSING  $text" -ForegroundColor Red; $problems.Add($text) } }
function Note($text) { Write-Host "  NOTE     $text" -ForegroundColor Yellow }

# the package made for one domain carries it in domain.txt, so the command needs no parameter
$domainFile = Join-Path $here 'domain.txt'
if (-not $Domain -and (Test-Path $domainFile)) { $Domain = (Get-Content $domainFile -Raw).Trim() }
if (-not $Domain) { throw 'Give the domain: .\install-server.ps1 -Domain accounts.example.co.zw' }
$Domain = $Domain.Trim().ToLowerInvariant()
if ($Domain -notmatch '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$') { throw "'$Domain' is not a domain name such as accounts.example.co.zw (no https://, no slash)." }

Write-Host "Checking this server for $Domain"
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $Check) { Say $admin 'Run this in an Administrator PowerShell (right-click PowerShell, Run as administrator)' }
$os = Get-CimInstance Win32_OperatingSystem
Say ([Environment]::Is64BitOperatingSystem) "A 64-bit Windows ($($os.Caption))"
$inet = Join-Path $env:windir 'System32\inetsrv'
$haveIis = $null -ne (Get-Service W3SVC -ErrorAction SilentlyContinue)
if ($Check) { Say $haveIis 'IIS (Web Server role) is installed: the installer turns it on' } elseif (-not $haveIis) { Note 'IIS is not installed yet: it is turned on below' }

# Java 25 or newer
if (-not $Java) {
  if ($env:JAVA_HOME -and (Test-Path "$env:JAVA_HOME\bin\java.exe")) { $Java = "$env:JAVA_HOME\bin\java.exe" }
  elseif (Get-Command java -ErrorAction SilentlyContinue) { $Java = (Get-Command java).Source }
  else { foreach ($p in (Get-ChildItem 'C:\Program Files\Eclipse Adoptium', 'C:\Program Files\Java' -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending)) { if (Test-Path "$($p.FullName)\bin\java.exe") { $Java = "$($p.FullName)\bin\java.exe"; break } } }
}
$javaOk = $false
if ($Java -and (Test-Path $Java)) {
  $text = (& cmd /c "`"$Java`" -version 2>&1" | Out-String)
  if ($text -match 'version "(\d+)') { $javaOk = [int]$Matches[1] -ge 25 }
}
Say $javaOk 'Java 25 or newer, 64-bit (Eclipse Temurin 25 from https://adoptium.net). Use -Java C:\path\to\java.exe if it is not found'

# MySQL listening, and its tools
$mysql = Test-NetConnection -ComputerName localhost -Port 3306 -WarningAction SilentlyContinue
Say $mysql.TcpTestSucceeded 'MySQL 8.0 or newer is installed and running on this server (port 3306), and sql\01-create-database-and-user.sql has been run'
$dump = Get-Command mysqldump -ErrorAction SilentlyContinue
if (-not $dump) { $dump = Get-ChildItem 'C:\Program Files\MySQL\*\bin\mysqldump.exe' -ErrorAction SilentlyContinue | Select-Object -First 1 }
if ($dump) { Write-Host "  OK       mysqldump for the nightly backup" -ForegroundColor Green } else { Note 'mysqldump was not found: set app.backup.mysqldump in C:\akery\config\application.yml, or backups will fail' }

# the package itself
$jar = Join-Path $here 'app\accounting.jar'
$web = Join-Path $here 'site'
$template = Join-Path $here 'iis\web.config.template'
$settingsSource = Join-Path $here 'config\application.yml'
Say (Test-Path $jar) 'app\accounting.jar is in the package'
Say (Test-Path (Join-Path $web 'index.html')) 'site\index.html is in the package'
Say (Test-Path $template) 'iis\web.config.template is in the package'
$settingsHere = Join-Path $AppHome 'config\application.yml'
Say ((Test-Path $settingsSource) -or (Test-Path $settingsHere)) 'config\application.yml is in the package (or already in C:\akery\config)'

# DNS: the name should already point here
try {
  $ips = [System.Net.Dns]::GetHostAddresses($Domain) | ForEach-Object { $_.IPAddressToString }
  $mine = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | ForEach-Object { $_.IPAddress }
  if ($ips | Where-Object { $mine -contains $_ }) { Write-Host "  OK       $Domain points at this server ($($ips -join ', '))" -ForegroundColor Green }
  else { Note "$Domain points at $($ips -join ', '), which is not an address of this server. That is right if the server is behind a firewall or router that forwards ports 80 and 443 to it." }
} catch { Note "$Domain is not in DNS yet. Add an A record pointing at this server's public address, or visitors cannot reach it." }

$haveCert = [bool]$CertThumbprint -or [bool]$PfxPath -or $RequireHttps
if ($haveCert) {
  if ($CertThumbprint) { Say ($null -ne (Get-ChildItem Cert:\LocalMachine\My, Cert:\LocalMachine\WebHosting -ErrorAction SilentlyContinue | Where-Object { $_.Thumbprint -eq ($CertThumbprint -replace '\s', '').ToUpperInvariant() })) "A certificate with thumbprint $CertThumbprint is in the server's certificate store (Personal or Web Hosting)" }
  if ($PfxPath) { Say (Test-Path $PfxPath) "The certificate file $PfxPath exists" }
} else { Note 'No certificate given: the site is set up for http only, and the guide says how to add https (step 8)' }
if ($RequireHttps -and -not $CertThumbprint -and -not $PfxPath) {
  Import-Module WebAdministration -ErrorAction SilentlyContinue
  $bound = $false
  try { $bound = $null -ne (Get-WebBinding -Name $SiteName -Protocol https -ErrorAction Stop) } catch { }
  Say $bound "The site $SiteName already has an https binding (win-acme or the earlier run made it)"
}

if ($Check) {
  if ($problems.Count) { Write-Host "`n$($problems.Count) thing(s) to fix before installing." -ForegroundColor Red } else { Write-Host "`nReady to install." -ForegroundColor Green }
  return
}
if ($problems.Count) { throw "Fix the $($problems.Count) missing item(s) above, then run again." }

# 1. IIS, and its two Microsoft modules
Write-Host "`nTurning on IIS"
$features = 'Web-Server', 'Web-Static-Content', 'Web-Default-Doc', 'Web-Http-Errors', 'Web-Http-Logging', 'Web-Filtering', 'Web-Stat-Compression', 'Web-Mgmt-Console'
if (Get-Command Install-WindowsFeature -ErrorAction SilentlyContinue) { Install-WindowsFeature -Name $features | Out-Null }
else {
  foreach ($f in 'IIS-WebServerRole', 'IIS-WebServer', 'IIS-StaticContent', 'IIS-DefaultDocument', 'IIS-HttpErrors', 'IIS-HttpLogging', 'IIS-RequestFiltering', 'IIS-HttpCompressionStatic', 'IIS-ManagementConsole') { Enable-WindowsOptionalFeature -Online -FeatureName $f -All -NoRestart | Out-Null }
}
foreach ($m in 'rewrite_amd64_en-US.msi', 'requestRouter_amd64.msi') {
  $have = if ($m -like 'rewrite*') { Test-Path (Join-Path $inet 'rewrite.dll') } else { Test-Path (Join-Path $env:ProgramFiles 'IIS\Application Request Routing\requestRouter.dll') }
  if ($have) { Write-Host "  already installed: $m" -ForegroundColor Green; continue }
  $path = Join-Path $here (Join-Path 'prereqs' $m)
  if ((Get-AuthenticodeSignature $path).Status -ne 'Valid') { throw "$m is not signed by Microsoft: not installing it" }
  Write-Host "  installing $m"
  $p = Start-Process msiexec.exe -ArgumentList '/i', "`"$path`"", '/qn', '/norestart' -Wait -PassThru
  if ($p.ExitCode -notin 0, 3010) { throw "$m failed to install (code $($p.ExitCode))" }
}

# 2. Settings: the packaged ones on the first install, never overwritten afterwards unless asked
foreach ($d in @('', 'config', 'logs', 'backups', 'storage')) { New-Item -ItemType Directory -Force (Join-Path $AppHome $d) | Out-Null }
if ((-not (Test-Path $settingsHere)) -or $ReplaceSettings) {
  $text = (Get-Content $settingsSource -Raw).Replace('{{DOMAIN}}', $Domain)
  [IO.File]::WriteAllText($settingsHere, $text, (New-Object Text.UTF8Encoding($false)))
  Write-Host "Settings written to $settingsHere" -ForegroundColor Green
} else { Note "$settingsHere already exists, so it was kept (use -ReplaceSettings to write the packaged one again)" }
if ((Get-Content $settingsHere -Raw) -match 'CHANGE-ME|\{\{') { throw "$settingsHere still has a placeholder in it. Fill it in first." }
icacls $settingsHere /inheritance:r /grant:r 'SYSTEM:(R)' 'Administrators:(F)' | Out-Null
icacls (Join-Path $AppHome 'logs') /grant 'SYSTEM:(OI)(CI)(M)' | Out-Null

# 3. The application, as a task that starts with Windows and restarts if it stops
$task = 'Akery Accounting'
if (Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process -Filter "Name = 'java.exe'" | Where-Object { $_.CommandLine -like '*accounting*.jar*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep -Seconds 2
Copy-Item $jar (Join-Path $AppHome 'accounting.jar') -Force
$run = "/c cd /d `"$AppHome`" && `"$Java`" -Xmx1g -jar accounting.jar >> logs\app.log 2>&1"
$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument $run
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$options = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Principal $principal -Settings $options -Force | Out-Null
Start-ScheduledTask -TaskName $task
Write-Host "Application started as the scheduled task '$task'" -ForegroundColor Green

# 4. IIS passes /api on to the application, and tells it whether the visitor used https
$appcmd = Join-Path $inet 'appcmd.exe'
& $appcmd set config -section:system.webServer/proxy /enabled:True /preserveHostHeader:False /commit:apphost | Out-Null
$vars = & $appcmd list config -section:system.webServer/rewrite/allowedServerVariables
if (-not ($vars -match 'HTTP_X_FORWARDED_PROTO')) { & $appcmd set config -section:system.webServer/rewrite/allowedServerVariables "/+[name='HTTP_X_FORWARDED_PROTO']" /commit:apphost | Out-Null }

# 5. Certificate
$thumb = ''
if ($PfxPath) {
  if (-not $PfxPassword) { $PfxPassword = Read-Host 'Password of the certificate file' -AsSecureString }
  $imported = Import-PfxCertificate -FilePath $PfxPath -CertStoreLocation Cert:\LocalMachine\My -Password $PfxPassword
  $thumb = $imported.Thumbprint
} elseif ($CertThumbprint) { $thumb = ($CertThumbprint -replace '\s', '').ToUpperInvariant() }
$store = if ($thumb -and (Test-Path "Cert:\LocalMachine\My\$thumb")) { 'My' } elseif ($thumb -and (Test-Path "Cert:\LocalMachine\WebHosting\$thumb")) { 'WebHosting' } else { 'My' }

# 6. The pages and the web.config (with the redirect to https only when there is a certificate)
New-Item -ItemType Directory -Force (Join-Path $WebRoot 'web') | Out-Null
robocopy $web (Join-Path $WebRoot 'web') /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw 'Copying the web pages failed' }
$redirect = ''
$hsts = ''
if ($thumb -or $RequireHttps) {
  $redirect = '<rule name="To https" stopProcessing="true"><match url=".*" /><conditions><add input="{HTTPS}" pattern="^OFF$" ignoreCase="true" /></conditions><action type="Redirect" url="https://{HTTP_HOST}/{R:0}" redirectType="Permanent" /></rule>'
  $hsts = '<add name="Strict-Transport-Security" value="max-age=31536000" />'
}
$config = (Get-Content $template -Raw).Replace('{{HTTPS_REDIRECT}}', $redirect).Replace('{{HSTS}}', $hsts)
[IO.File]::WriteAllText((Join-Path $WebRoot 'web\web.config'), $config, (New-Object Text.UTF8Encoding($false)))

# 7. The application pool and the site, bound to the domain
Import-Module WebAdministration
if (-not (Test-Path "IIS:\AppPools\$SiteName")) { New-WebAppPool -Name $SiteName | Out-Null }
Set-ItemProperty "IIS:\AppPools\$SiteName" managedRuntimeVersion ''
if (-not (Get-Website -Name $SiteName -ErrorAction SilentlyContinue)) {
  $busy = Get-WebBinding -Port 80 | Where-Object { $_.bindingInformation -in "*:80:", "*:80:$Domain" }
  if ($busy) { Note "Another IIS site already answers on port 80 for every name (usually 'Default Web Site'). Stop it, or it will take the visitors: Stop-Website 'Default Web Site'" }
  New-Website -Name $SiteName -PhysicalPath (Join-Path $WebRoot 'web') -ApplicationPool $SiteName -Port 80 -HostHeader $Domain | Out-Null
} else { Set-ItemProperty "IIS:\Sites\$SiteName" physicalPath (Join-Path $WebRoot 'web') }
if ($thumb) {
  if (-not (Get-WebBinding -Name $SiteName -Protocol https -ErrorAction SilentlyContinue)) { New-WebBinding -Name $SiteName -Protocol https -Port 443 -HostHeader $Domain -SslFlags 1 | Out-Null }
  $binding = Get-WebBinding -Name $SiteName -Protocol https
  $binding.AddSslCertificate($thumb, $store)
  Write-Host "https is bound to $Domain with the certificate $thumb" -ForegroundColor Green
}
icacls (Join-Path $WebRoot 'web') /grant "IIS AppPool\${SiteName}:(OI)(CI)(RX)" | Out-Null
Start-Website -Name $SiteName -ErrorAction SilentlyContinue

# 8. Windows firewall: the web ports in, nothing else (MySQL and the application stay on this machine)
foreach ($rule in @(@{ n = 'Akery http'; p = 80 }, @{ n = 'Akery https'; p = 443 })) {
  if (-not (Get-NetFirewallRule -DisplayName $rule.n -ErrorAction SilentlyContinue)) { New-NetFirewallRule -DisplayName $rule.n -Direction Inbound -Protocol TCP -LocalPort $rule.p -Action Allow | Out-Null }
}

# 9. Wait for the application, then ask for a page that needs sign-in: a 401 means IIS reached it
Write-Host "`nWaiting for the application to start and build its database (the first start takes 1 to 3 minutes)..."
$headers = @{ Host = $Domain }
$status = 0
for ($i = 0; $i -lt 80 -and $status -eq 0; $i++) {
  try { $r = Invoke-WebRequest 'http://localhost/api/me' -Headers $headers -UseBasicParsing -MaximumRedirection 0 -ErrorAction Stop; $status = [int]$r.StatusCode }
  catch { if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode } else { Start-Sleep -Seconds 3 } }
}
if ($status -eq 401) { Write-Host "`nDone. IIS reaches the application (the answer 401 means sign in is needed)." -ForegroundColor Green }
elseif ($status -in 301, 302, 308) { Write-Host "`nDone. IIS answers and sends visitors to https." -ForegroundColor Green }
else { Write-Host "`nThe site answered '$status' instead of 401. See $AppHome\logs\app.log, and the troubleshooting table in the guide." -ForegroundColor Red }
Write-Host "Open http$(if ($thumb -or $RequireHttps) { 's' })://$Domain and sign in as the platform owner (the login is in $settingsHere)."
if (-not $thumb -and -not $RequireHttps) { Write-Host 'No certificate yet: follow step 8 of the guide to add https, then run this script again with -CertThumbprint.' -ForegroundColor Yellow }
