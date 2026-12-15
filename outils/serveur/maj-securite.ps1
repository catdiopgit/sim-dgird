# SIM-DGIRD - Mises a jour de securite (Windows Server 2019). Utilise en production le 15/12/2026.
# En administrateur :
#   powershell -ExecutionPolicy Bypass -File C:\sim-dgird\outils\serveur\maj-securite.ps1 [-Kb 5143582,5139772]  (avant redemarrage)
#   powershell -ExecutionPolicy Bypass -File C:\sim-dgird\outils\serveur\maj-securite.ps1 -Verifier               (apres redemarrage)
# Avant redemarrage : sauvegarde -> machineKey -> noms 8.3 -> HTTP/2 -> correctifs Windows/.NET.
# Le SIM reste en service pendant toute cette phase ; seul le redemarrage coupe (environ 5 min).
# Pour un mois suivant : lancer d'abord diagnostic-securite.ps1, puis passer les KB voulus avec -Kb.
param([switch]$Verifier, [string[]]$Kb = @('5143582', '5139772', '890830', '2267602'))
$ErrorActionPreference = 'Stop'
$dossier = 'C:\maj-securite'
New-Item -ItemType Directory -Force $dossier | Out-Null
$app = 'C:\sim-dgird'
$http = 'HKLM:\SYSTEM\CurrentControlSet\Services\HTTP\Parameters'
$kbVoulus = $Kb   # par defaut : correctifs du 8 decembre 2026 (cumulatif Windows, cumulatif .NET, MSRT, Defender)
function Ecrire($m, $c = 'Gray') { Write-Host $m -ForegroundColor $c }

if ($Verifier) {
  $os = Get-CimInstance Win32_OperatingSystem
  Ecrire "Systeme : build $($os.BuildNumber).$((Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').UBR), demarre le $($os.LastBootUpTime.ToString('dd/MM/yyyy HH:mm'))" Cyan
  $s = (New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher()
  $hist = $s.QueryHistory(0, 30) | Where-Object { $_.Title -match ($kbVoulus -join '|') } | Select-Object -First 6
  foreach ($h in $hist) { Ecrire ("  {0:dd/MM HH:mm}  {1}  {2}" -f $h.Date, $(switch ($h.ResultCode) { 2 { 'OK    ' } 3 { 'PARTIEL' } 4 { 'ECHEC ' } default { "code $($h.ResultCode)" } }), $h.Title) }
  $hp = Get-ItemProperty $http
  Ecrire "HTTP/2 : EnableHttp2Tls=$($hp.EnableHttp2Tls) EnableHttp2Cleartext=$($hp.EnableHttp2Cleartext) (attendu 0 / 0)"
  Ecrire "Noms 8.3 : NtfsDisable8dot3NameCreation=$((Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem').NtfsDisable8dot3NameCreation) (attendu 1)"
  Ecrire "Noms courts restants dans C:\sim-dgird : $(@(cmd /c dir /x /s /ad $app 2>$null | Select-String '~\d' ).Count)"
  Ecrire "Service SimDgirdApi : $((Get-Service SimDgirdApi).Status)"
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $code = $null; $limite = (Get-Date).AddSeconds(120)
  do {
    try { Invoke-WebRequest 'https://sim-dgird.sec.gouv.sn/api/auth/login' -Method Post -ContentType 'application/json' -Body '{"email":"verification@sim.local","password":"x"}' -UseBasicParsing -TimeoutSec 10 | Out-Null; $code = 200 }
    catch { $code = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 'sans reponse' } }
    if ($code -ne 401) { Start-Sleep 5 }
  } while ($code -ne 401 -and (Get-Date) -lt $limite)
  $page = try { (Invoke-WebRequest 'https://sim-dgird.sec.gouv.sn/' -UseBasicParsing -TimeoutSec 15).StatusCode } catch { 'erreur' }
  Ecrire "https://sim-dgird.sec.gouv.sn : page $page (attendu 200), API $code (attendu 401)"
  $red = Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending'
  if ($page -eq 200 -and $code -eq 401) { Ecrire "SIM OPERATIONNEL$(if ($red) { ' - un nouveau redemarrage est encore demande par Windows' })" Green }
  else { Ecrire 'SIM NON OPERATIONNEL : envoyer cet ecran.' Red }
  exit
}

Start-Transcript -Path "$dossier\journal-$(Get-Date -Format 'yyyyMMdd-HHmm').txt" | Out-Null

# 1. Sauvegarde : base, web.config, registre modifie
$b = "C:\backups\maj-securite-$(Get-Date -Format 'yyyyMMdd-HHmm')"
New-Item -ItemType Directory -Force $b | Out-Null
function Lire-Env($cle) { $l = Get-Content "$app\.env" | Where-Object { $_ -match "^$cle=" } | Select-Object -First 1; if ($l) { ($l -replace "^$cle=", '').Trim('"') } }
$env:PGPASSWORD = Lire-Env 'DB_PASSWORD'
$pgdump = (Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\pg_dump.exe' | Sort-Object FullName -Descending | Select-Object -First 1).FullName
& $pgdump -h (Lire-Env 'DB_HOST') -U (Lire-Env 'DB_USERNAME') -Fc -f "$b\base.dump" (Lire-Env 'DB_DATABASE')
if ($LASTEXITCODE -ne 0) { Ecrire 'ECHEC de la sauvegarde de la base : rien n''a ete modifie.' Red; Stop-Transcript | Out-Null; exit 1 }
Remove-Item Env:\PGPASSWORD
Copy-Item "$app\dist\web.config" $b
reg export 'HKLM\SYSTEM\CurrentControlSet\Services\HTTP\Parameters' "$b\http-parameters.reg" /y | Out-Null
reg export 'HKLM\SYSTEM\CurrentControlSet\Control\FileSystem' "$b\filesystem.reg" /y | Out-Null
if (Test-Path 'HKLM:\SOFTWARE\Microsoft\ASP.NET\4.0.30319.0\AutoGenKeys') { reg export 'HKLM\SOFTWARE\Microsoft\ASP.NET\4.0.30319.0\AutoGenKeys' "$b\aspnet-autogenkeys.reg" /y | Out-Null }
Ecrire "1. Sauvegarde : $b" Green

# 2. machineKey : aucune cle explicite (diagnostic) -> on efface les cles generees
#    automatiquement par ASP.NET ; de nouvelles cles sont creees au prochain demarrage des pools.
$n = 0
$racines = @('HKLM:\SOFTWARE\Microsoft\ASP.NET\4.0.30319.0\AutoGenKeys', 'HKLM:\SOFTWARE\Microsoft\ASP.NET\2.0.50727.0\AutoGenKeys')
foreach ($r in $racines) { if (Test-Path $r) { Get-ChildItem $r | ForEach-Object { Remove-Item $_.PSPath -Recurse -Force; $n++ } } }
Get-ChildItem 'Registry::HKEY_USERS' -ErrorAction SilentlyContinue | ForEach-Object {
  foreach ($v in '4.0.30319.0', '2.0.50727.0') { $k = Join-Path $_.PSPath "Software\Microsoft\ASP.NET\$v"
    if (Test-Path $k) { foreach ($nom in 'AutoGenKeyV4', 'AutoGenKeyCreationTimeV4', 'AutoGenKey', 'AutoGenKeyCreationTime', 'AutoGenKeyFormat') { if ((Get-ItemProperty $k).$nom) { Remove-ItemProperty $k -Name $nom -Force; $n++ } } } }
}
Ecrire "2. machineKey : $n jeu(x) de cles automatiques efface(s) ; regeneration au redemarrage." Green

# 3. Noms courts 8.3 : plus de creation sur aucun volume, suppression des noms existants
#    dans les dossiers web (les noms references dans le registre sont conserves).
fsutil 8dot3name set 1 | Out-Null
foreach ($d in "$app", 'C:\Sites', 'C:\inetpub') {
  if (Test-Path $d) { $res = fsutil 8dot3name strip /s /v $d 2>&1 | Out-String; $res | Out-File "$b\8dot3-strip.txt" -Append
    Ecrire ("   {0} : {1}" -f $d, (($res -split "`n" | Where-Object { $_ -match 'Total|supprim|stripped|ignor|skipped|exclu' }) -join ' / ').Trim()) }
}
Ecrire '3. Noms 8.3 : creation desactivee, noms existants supprimes dans les dossiers web (detail : 8dot3-strip.txt).' Green

# 4. HTTP/2 desactive (HTTP.sys ; pris en compte au redemarrage). Le SIM fonctionne en HTTP/1.1.
New-ItemProperty $http -Name EnableHttp2Tls -PropertyType DWord -Value 0 -Force | Out-Null
New-ItemProperty $http -Name EnableHttp2Cleartext -PropertyType DWord -Value 0 -Force | Out-Null
Ecrire '4. HTTP/2 : desactive (effectif apres redemarrage).' Green

# 5. Correctifs du 8 decembre 2026 (Windows Update)
Ecrire '5. Correctifs : recherche...' Cyan
$session = New-Object -ComObject Microsoft.Update.Session
$r = $session.CreateUpdateSearcher().Search("IsInstalled=0 and IsHidden=0 and Type='Software'")
$liste = New-Object -ComObject Microsoft.Update.UpdateColl
foreach ($u in $r.Updates) { if (@($u.KBArticleIDs | Where-Object { $kbVoulus -contains $_ }).Count) { if (-not $u.EulaAccepted) { $u.AcceptEula() }; $liste.Add($u) | Out-Null; Ecrire "   retenu : $($u.Title)" } }
if ($liste.Count -eq 0) { Ecrire '   aucun correctif a installer.' Yellow }
else {
  Ecrire '   telechargement...' Cyan
  $dl = $session.CreateUpdateDownloader(); $dl.Updates = $liste; $dl.Download() | Out-Null
  Ecrire '   installation (peut durer 20 a 40 min, ne pas fermer cette fenetre)...' Cyan
  $in = $session.CreateUpdateInstaller(); $in.Updates = $liste; $res = $in.Install()
  for ($i = 0; $i -lt $liste.Count; $i++) {
    $c = $res.GetUpdateResult($i).ResultCode
    Ecrire ("   {0} : {1}" -f $(switch ($c) { 2 { 'OK' } 3 { 'PARTIEL' } 4 { 'ECHEC' } default { "code $c" } }), $liste.Item($i).Title) $(if ($c -eq 2) { 'Green' } else { 'Red' })
  }
}

Stop-Transcript | Out-Null
Ecrire ''
Ecrire 'PHASE 1 TERMINEE. Redemarrer le serveur (Restart-Computer), puis lancer avec -Verifier.' Green
