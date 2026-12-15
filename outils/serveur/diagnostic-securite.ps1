# Diagnostic avant mises à jour de sécurité (lecture seule : ne modifie rien).
$ErrorActionPreference = 'Continue'
$sortie = 'C:\maj-securite\diagnostic.txt'
New-Item -ItemType Directory -Force (Split-Path $sortie) | Out-Null
$l = New-Object System.Collections.Generic.List[string]
function A($t) { $l.Add([string]$t) }

$os = Get-CimInstance Win32_OperatingSystem
A "== SYSTEME : $($os.Caption) | build $($os.BuildNumber).$((Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').UBR) | demarre le $($os.LastBootUpTime.ToString('dd/MM/yyyy HH:mm'))"
$net = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full' -ErrorAction SilentlyContinue).Release
A ".NET Framework 4 : release $net"
$red = @('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending', 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired') | Where-Object { Test-Path $_ }
A "Redemarrage en attente : $(if ($red) { 'OUI' } else { 'non' })"
$wsus = (Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate' -ErrorAction SilentlyContinue).WUServer
A "Source des mises a jour : $(if ($wsus) { "WSUS $wsus" } else { 'Windows Update (Internet)' })"
A "== 6 DERNIERS CORRECTIFS INSTALLES"
Get-HotFix | Sort-Object { $_.InstalledOn } -Descending | Select-Object -First 6 | ForEach-Object { A ("  {0}  {1:dd/MM/yyyy}  {2}" -f $_.HotFixID, $_.InstalledOn, $_.Description) }

A "== MISES A JOUR DISPONIBLES (recherche...)"
try {
  $s = (New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher()
  $r = $s.Search("IsInstalled=0 and IsHidden=0 and Type='Software'")
  if ($r.Updates.Count -eq 0) { A '  aucune' }
  foreach ($u in $r.Updates) { A ("  KB{0} | {1:N0} Mo | {2}" -f ($u.KBArticleIDs -join ','), ($u.MaxDownloadSize / 1MB), $u.Title) }
} catch { A "  recherche impossible : $($_.Exception.Message)" }

A "== IIS"
Import-Module WebAdministration -ErrorAction SilentlyContinue
foreach ($site in Get-Website) {
  A ("  Site '{0}' ({1}) pool={2} chemin={3}" -f $site.Name, $site.State, $site.applicationPool, $site.PhysicalPath)
  A ("     liaisons : " + (($site.Bindings.Collection | ForEach-Object { "$($_.protocol) $($_.bindingInformation) sslFlags=$($_.sslFlags)" }) -join ' ; '))
  foreach ($app in Get-WebApplication -Site $site.Name) { A ("     application {0} pool={1} chemin={2}" -f $app.path, $app.applicationPool, $app.PhysicalPath) }
}
foreach ($p in Get-ChildItem IIS:\AppPools) { A ("  Pool '{0}' ({1}) .NET='{2}' pipeline={3}" -f $p.Name, $p.State, $p.managedRuntimeVersion, $p.managedPipelineMode) }
$asp = Get-WindowsFeature Web-Asp-Net45, Web-Asp-Net, NET-Framework-45-ASPNET -ErrorAction SilentlyContinue | Where-Object Installed
A "  Fonctions ASP.NET installees : $(if ($asp) { ($asp.Name -join ', ') } else { 'aucune' })"

A "== MACHINEKEY (les cles ne sont jamais affichees)"
foreach ($cfg in "$env:windir\Microsoft.NET\Framework64\v4.0.30319\Config\machine.config", "$env:windir\Microsoft.NET\Framework64\v4.0.30319\Config\web.config", "$env:windir\Microsoft.NET\Framework\v4.0.30319\Config\web.config") {
  if (Test-Path $cfg) { $mk = Select-String -Path $cfg -Pattern '<machineKey' -SimpleMatch
    A "  $cfg : $(if ($mk) { if ($mk.Line -match 'validationKey=\"[0-9A-Fa-f]{20,}') { 'CLE EXPLICITE' } else { 'machineKey sans cle explicite' } } else { 'pas de machineKey (generation automatique)' })" }
}
$chemins = @(Get-Website | ForEach-Object { [Environment]::ExpandEnvironmentVariables($_.PhysicalPath) }) + @(Get-Website | ForEach-Object { Get-WebApplication -Site $_.Name } | ForEach-Object { [Environment]::ExpandEnvironmentVariables($_.PhysicalPath) })
foreach ($c in ($chemins | Sort-Object -Unique)) {
  Get-ChildItem $c -Filter web.config -Recurse -Depth 3 -ErrorAction SilentlyContinue | ForEach-Object {
    $mk = Select-String -Path $_.FullName -Pattern '<machineKey' -SimpleMatch
    if ($mk) { A "  $($_.FullName) : $(if ($mk.Line -match 'Key=\"[0-9A-Fa-f]{20,}') { 'CLE EXPLICITE' } else { 'machineKey sans cle explicite' })" }
  }
}
$hkcu = Get-ChildItem 'Registry::HKEY_USERS\*\Software\Microsoft\ASP.NET\4.0.30319.0\AutoGenKeyV4' -ErrorAction SilentlyContinue
A "  Cles generees automatiquement (registre, par compte de pool) : $(@($hkcu).Count)"

A "== NOMS COURTS 8.3"
foreach ($v in Get-Volume | Where-Object { $_.DriveLetter -and $_.DriveType -eq 'Fixed' }) { A ("  {0}: {1}" -f $v.DriveLetter, ((fsutil 8dot3name query "$($v.DriveLetter):" | Select-String 'state|etat|état') -join ' / ')) }
A "  Reglage global : $((Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem').NtfsDisable8dot3NameCreation)"
A "  Exemple : $((cmd /c dir /x C:\ 2>$null | Select-String '~1' | Select-Object -First 3) -join ' | ')"

A "== HTTP/2"
$hp = Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Services\HTTP\Parameters' -ErrorAction SilentlyContinue
A "  EnableHttp2Tls=$($hp.EnableHttp2Tls) EnableHttp2Cleartext=$($hp.EnableHttp2Cleartext) (vide = actif par defaut)"
A "  Services HTTP.sys : $((netsh http show servicestate view=requestq 2>$null | Select-String 'Request queue name' | Measure-Object).Count) files de requetes"

$l | Set-Content $sortie -Encoding UTF8
$l | ForEach-Object { Write-Host $_ }
Write-Host "Rapport : $sortie" -ForegroundColor Cyan
