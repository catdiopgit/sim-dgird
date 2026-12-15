# SIM-DGIRD — sécurisation du serveur, lot 3 : suite du test de sécurité SENUM
# (SENUM-CYB-SIM-2026-001, constats V2 et V4).
# À lancer en administrateur, APRÈS securiser-lot1.ps1 et securiser-lot2.ps1 :
#   powershell -ExecutionPolicy Bypass -File C:\sim-dgird\outils\serveur\securiser-lot3.ps1
# Options :
#   -ActiverPareFeu      active le pare-feu Windows sur les profils où il est
#                        éteint (les règles de blocage des lots 1 et 2 n'ont
#                        aucun effet tant qu'il est éteint). Avant de l'activer,
#                        le script autorise le site (80, 8080) et le bureau à
#                        distance (3389), pour ne pas couper l'administration.
#   -PosteAdmin <adresse> limite le bureau à distance, SMB et WinRM à ce poste
#                        (ou ce réseau, ex. 10.31.12.0/24). Sans cette option,
#                        ces accès ne sont pas modifiés. ATTENTION : lancer le
#                        script depuis ce poste (ou sur la console), sinon la
#                        session de bureau à distance en cours sera coupée.
# Ce script :
#  1. fait écouter l'API sur 127.0.0.1 seulement (API_HOST) et fait passer IIS
#     par 127.0.0.1:3001 ;
#  2. fait écouter PostgreSQL sur la machine locale seulement
#     (listen_addresses = 'localhost') et retire de pg_hba.conf les accès
#     depuis d'autres postes ;
#  3. vérifie le pare-feu et (re)pose les règles de blocage 3001 et 5432 ;
#  4. retire l'en-tête « X-Powered-By: ARR/3.0 » posé au niveau du serveur IIS
#     et durcit la CSP (object-src 'none', style-src sans 'unsafe-inline').
# Chaque étape est vérifiée ; en cas d'échec, la configuration précédente est remise.
param(
  [switch]$ActiverPareFeu,
  [string]$PosteAdmin
)
$ErrorActionPreference = 'Stop'
Import-Module WebAdministration
$app = 'C:\sim-dgird'
$horodatage = Get-Date -Format 'yyyyMMdd-HHmm'
$sauvegarde = "C:\backups\lot3-$horodatage"
New-Item -ItemType Directory -Force -Path $sauvegarde | Out-Null
$envFichier = Join-Path $app '.env'
$webConfig = Join-Path $app 'dist\web.config'
Copy-Item $envFichier (Join-Path $sauvegarde 'env.avant') -Force
Copy-Item $webConfig (Join-Path $sauvegarde 'web.config.avant') -Force
$resultats = @("Sauvegarde de la configuration : $sauvegarde")

function Lire-Env($cle) {
  $ligne = Get-Content $envFichier | Where-Object { $_ -match "^$cle=" } | Select-Object -First 1
  if ($ligne) { return ($ligne -replace "^$cle=", '').Trim('"') }
  return $null
}
function Ecrire-Env($cle, $valeur) {
  $lignes = Get-Content $envFichier
  if ($lignes | Where-Object { $_ -match "^$cle=" }) {
    $lignes = $lignes | ForEach-Object { if ($_ -match "^$cle=") { "$cle=$valeur" } else { $_ } }
  } else { $lignes += "$cle=$valeur" }
  # Écriture sans BOM : le fichier .env doit rester lisible par l'API.
  [IO.File]::WriteAllLines($envFichier, [string[]]$lignes)
}
function Tester-Site {
  try { return (Invoke-WebRequest 'http://localhost:8080/' -UseBasicParsing -TimeoutSec 15).StatusCode -eq 200 } catch { return $false }
}
# L'API répond (401 ou 429 sur un identifiant inconnu) en passant par IIS, donc
# avec la base joignable.
function Tester-Api {
  try {
    Invoke-WebRequest 'http://localhost:8080/api/auth/login' -Method Post -ContentType 'application/json' -Body '{"email":"verification@sim.local","password":"x"}' -UseBasicParsing -TimeoutSec 20 | Out-Null
    return $false
  } catch {
    $code = $_.Exception.Response.StatusCode.value__
    return ($code -eq 401 -or $code -eq 429)
  }
}
function Attendre-Api {
  for ($i = 0; $i -lt 8; $i++) { Start-Sleep 5; if (Tester-Api) { return $true } }
  return $false
}
function Ecoute($port) {
  @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue | ForEach-Object { $_.LocalAddress } | Sort-Object -Unique)
}
function Locale($adresses) { $adresses.Count -gt 0 -and -not ($adresses | Where-Object { $_ -notin @('127.0.0.1', '::1') }) }

# ---------- 1. API sur 127.0.0.1 ----------
$portApi = Lire-Env 'PORT'; if (-not $portApi) { $portApi = '3001' }
Ecrire-Env 'API_HOST' '127.0.0.1'
# IIS doit joindre l'API par 127.0.0.1 : « localhost » peut se résoudre en ::1,
# où l'API n'écoute plus.
$contenuWeb = [IO.File]::ReadAllText($webConfig)
if ($contenuWeb -match "localhost:$portApi") {
  [IO.File]::WriteAllText($webConfig, $contenuWeb.Replace("localhost:$portApi", "127.0.0.1:$portApi"), (New-Object Text.UTF8Encoding $false))
}
Restart-Service SimDgirdApi
if (Attendre-Api) {
  $resultats += "API : n'écoute plus que sur 127.0.0.1:$portApi (" + ((Ecoute $portApi) -join ', ') + ')'
} else {
  Copy-Item (Join-Path $sauvegarde 'env.avant') $envFichier -Force
  Copy-Item (Join-Path $sauvegarde 'web.config.avant') $webConfig -Force
  Restart-Service SimDgirdApi
  Start-Sleep 10
  $resultats += 'API : ECHEC avec API_HOST=127.0.0.1, configuration précédente remise'
}

# ---------- 2. PostgreSQL en local seulement ----------
$portBase = Lire-Env 'DB_PORT'; if (-not $portBase) { $portBase = '5432' }
$hoteBase = Lire-Env 'DB_HOST'
if ($hoteBase -notin @('127.0.0.1', 'localhost', '::1')) {
  $resultats += "PostgreSQL : non modifié, l'API se connecte à $hoteBase (lancer d'abord securiser-lot2.ps1)"
} else {
  $servicePg = Get-CimInstance Win32_Service | Where-Object { $_.Name -like 'postgresql*' } | Select-Object -First 1
  $donnees = if ($servicePg -and $servicePg.PathName -match '-D\s+"([^"]+)"') { $Matches[1] } elseif ($servicePg -and $servicePg.PathName -match '-D\s+(\S+)') { $Matches[1] } else { $null }
  if (-not $donnees -or -not (Test-Path (Join-Path $donnees 'postgresql.conf'))) {
    $resultats += 'PostgreSQL : dossier de données introuvable, non modifié'
  } else {
    $conf = Join-Path $donnees 'postgresql.conf'
    $hba = Join-Path $donnees 'pg_hba.conf'
    Copy-Item $conf (Join-Path $sauvegarde 'postgresql.conf.avant') -Force
    Copy-Item $hba (Join-Path $sauvegarde 'pg_hba.conf.avant') -Force
    $lignes = [IO.File]::ReadAllLines($conf)
    $lignes = $lignes | Where-Object { $_ -notmatch '^\s*listen_addresses\s*=' }
    $lignes += "listen_addresses = 'localhost'`t# SIM lot 3 : base joignable depuis la machine locale seulement"
    [IO.File]::WriteAllLines($conf, [string[]]$lignes)
    # pg_hba.conf : les lignes « host » d'une autre adresse que la boucle locale
    # sont mises en commentaire (conservées pour mémoire).
    $hbaLignes = [IO.File]::ReadAllLines($hba) | ForEach-Object {
      $champs = ($_ -replace '#.*$', '').Trim() -split '\s+'
      if ($champs[0] -match '^host' -and $champs.Count -ge 4 -and $champs[3] -notin @('127.0.0.1/32', '127.0.0.1', '::1/128', '::1', 'localhost', 'samehost')) { "# SIM lot 3 (accès distant retiré) : $_" } else { $_ }
    }
    [IO.File]::WriteAllLines($hba, [string[]]$hbaLignes)
    Restart-Service $servicePg.Name
    Start-Sleep 5
    Restart-Service SimDgirdApi
    if (Attendre-Api) {
      $resultats += "PostgreSQL : n'écoute plus que sur la machine locale (" + ((Ecoute $portBase) -join ', ') + '), accès distants retirés de pg_hba.conf'
    } else {
      Copy-Item (Join-Path $sauvegarde 'postgresql.conf.avant') $conf -Force
      Copy-Item (Join-Path $sauvegarde 'pg_hba.conf.avant') $hba -Force
      Restart-Service $servicePg.Name
      Start-Sleep 5
      Restart-Service SimDgirdApi
      Start-Sleep 10
      $resultats += 'PostgreSQL : ECHEC après restriction, configuration précédente remise'
    }
  }
}

# ---------- 3. Pare-feu ----------
function Regle($nom, $port, $action, $distant) {
  Get-NetFirewallRule -DisplayName $nom -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  $p = @{ DisplayName = $nom; Direction = 'Inbound'; Protocol = 'TCP'; LocalPort = $port; Action = $action }
  if ($distant) { $p.RemoteAddress = $distant }
  New-NetFirewallRule @p | Out-Null
}
Regle 'SIM-DGIRD API locale uniquement' $portApi 'Block' $null
Regle 'SIM-DGIRD PostgreSQL local uniquement' $portBase 'Block' $null
$eteints = @(Get-NetFirewallProfile | Where-Object { -not $_.Enabled } | ForEach-Object { $_.Name })
if ($eteints.Count -eq 0) {
  $resultats += "Pare-feu : actif sur tous les profils, ports $portApi et $portBase bloqués"
} elseif ($ActiverPareFeu) {
  Regle 'SIM-DGIRD site web' @('80', '8080') 'Allow' $null
  Regle 'SIM-DGIRD bureau à distance' '3389' 'Allow' $(if ($PosteAdmin) { $PosteAdmin } else { $null })
  Set-NetFirewallProfile -Name $eteints -Enabled True
  $resultats += "Pare-feu : activé sur $($eteints -join ', ') (site et bureau à distance autorisés), ports $portApi et $portBase bloqués"
} else {
  $resultats += "Pare-feu : ETEINT sur $($eteints -join ', ') : les règles de blocage n'ont pas d'effet. Relancer avec -ActiverPareFeu."
}
if ($PosteAdmin) {
  # Bureau à distance, SMB et WinRM : seulement depuis le poste d'administration.
  # Les règles « Allow » d'origine de Windows sont limitées à ce poste.
  foreach ($groupe in @('@FirewallAPI.dll,-28752', '@FirewallAPI.dll,-28502', '@FirewallAPI.dll,-30267')) {
    Get-NetFirewallRule -Group $groupe -Direction Inbound -ErrorAction SilentlyContinue | Where-Object { $_.Action -eq 'Allow' } |
      Set-NetFirewallRule -RemoteAddress $PosteAdmin
  }
  Regle 'SIM-DGIRD bureau à distance' '3389' 'Allow' $PosteAdmin
  $resultats += "Pare-feu : bureau à distance, partage de fichiers (SMB) et WinRM limités à $PosteAdmin"
}

# ---------- 4. En-têtes IIS ----------
# ARR ajoute « X-Powered-By: ARR/3.0 » au niveau du serveur : le retrait au
# niveau du site (lot 2) ne suffit pas.
$niveauServeur = 'MACHINE/WEBROOT/APPHOST'
$entetesServeur = Get-WebConfigurationProperty -PSPath $niveauServeur -Filter 'system.webServer/httpProtocol/customHeaders' -Name '.' -ErrorAction SilentlyContinue
if ($entetesServeur.Collection | Where-Object { $_.name -eq 'X-Powered-By' }) {
  Copy-Item "$env:windir\System32\inetsrv\config\applicationHost.config" (Join-Path $sauvegarde 'applicationHost.config.avant') -Force
  Remove-WebConfigurationProperty -PSPath $niveauServeur -Filter 'system.webServer/httpProtocol/customHeaders' -Name '.' -AtElement @{ name = 'X-Powered-By' }
}
# CSP : object-src 'none' et style-src sans 'unsafe-inline' (les écrans du SIM
# n'injectent plus de styles en ligne depuis cette version).
$contenuWeb = [IO.File]::ReadAllText($webConfig)
$csp = $contenuWeb.Replace("object-src 'self' blob:", "object-src 'none'").Replace("style-src 'self' 'unsafe-inline'", "style-src 'self'")
if ($csp -ne $contenuWeb) {
  [IO.File]::WriteAllText($webConfig, $csp, (New-Object Text.UTF8Encoding $false))
}
Start-Sleep 2
if (Tester-Site) {
  $reponse = Invoke-WebRequest 'http://localhost:8080/' -UseBasicParsing -TimeoutSec 15
  # Contrôle sur une réponse relayée par ARR (/api) : la page d'accueil, servie
  # sans ARR, ne porte jamais l'en-tête d'ARR.
  try { $powered = (Invoke-WebRequest 'http://localhost:8080/api/auth/me' -UseBasicParsing -TimeoutSec 15).Headers['X-Powered-By'] }
  catch { $powered = if ($_.Exception.Response) { $_.Exception.Response.Headers['X-Powered-By'] } else { $null } }
  if ($powered) { $resultats += "IIS : l'en-tête X-Powered-By est toujours présent sur l'API ($powered) : lancer retirer-entete-arr.ps1" } else { $resultats += "IIS : en-tête X-Powered-By absent des réponses de l'API" }
  $cspLue = [string]$reponse.Headers['Content-Security-Policy']
  if ($cspLue -match "object-src 'none'" -and $cspLue -notmatch "unsafe-inline") { $resultats += "IIS : CSP durcie (object-src 'none', style-src sans 'unsafe-inline')" } else { $resultats += "IIS : CSP pas encore durcie : relancer securiser-lot2.ps1 puis ce script" }
} else {
  Copy-Item (Join-Path $sauvegarde 'web.config.avant') $webConfig -Force
  if (Test-Path (Join-Path $sauvegarde 'applicationHost.config.avant')) {
    Copy-Item (Join-Path $sauvegarde 'applicationHost.config.avant') "$env:windir\System32\inetsrv\config\applicationHost.config" -Force
  }
  $resultats += 'IIS : ECHEC, configuration précédente remise'
}

$resultats += 'Service : ' + (Get-Service SimDgirdApi).Status
$resultats += "Ports en écoute : API $portApi sur " + ((Ecoute $portApi) -join ', ') + " ; base $portBase sur " + ((Ecoute $portBase) -join ', ')
if (-not (Locale (Ecoute $portApi)) -or -not (Locale (Ecoute $portBase))) { $resultats += 'ATTENTION : un des deux ports écoute encore sur une adresse réseau.' }
$resultats | ForEach-Object { Write-Output $_ }
Write-Output 'À vérifier depuis un autre poste : Test-NetConnection 10.121.221.141 -Port 3001 puis -Port 5432 (les deux doivent échouer).'
