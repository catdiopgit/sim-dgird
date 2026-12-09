# SIM-DGIRD : retrait de l'en-tête « X-Powered-By: ARR/3.0 » (test SENUM, constat V4).
# À lancer en administrateur :
#   powershell -ExecutionPolicy Bypass -File C:\sim-dgird\outils\serveur\retirer-entete-arr.ps1
# ARR ajoute lui-même cet en-tête aux réponses qu'il relaie (/api) : le retirer
# des en-têtes personnalisés d'IIS ne suffit pas, et la page d'accueil (servie
# sans ARR) ne le montre pas.
# 1. Règle de réécriture sortante du site : vide l'en-tête (la version d'ARR
#    n'est plus divulguée). Elle reste en place tant que l'étape 2 n'a pas prouvé
#    qu'elle est inutile.
# 2. Réglage d'ARR arrResponseHeader = false (niveau serveur), puis redémarrage
#    d'IIS (ARR ne relit ce réglage qu'à ce moment-là ; coupure de quelques
#    secondes) : ARR n'ajoute plus l'en-tête. Si l'en-tête disparaît aussi sans
#    la règle, celle-ci est retirée.
# Chaque étape est contrôlée sur une réponse de l'API et affichée ; en cas
# d'échec d'une étape, sa configuration précédente est remise.
$ErrorActionPreference = 'Stop'
Import-Module WebAdministration
$webConfig = 'C:\sim-dgird\dist\web.config'
$appHost = "$env:windir\System32\inetsrv\config\applicationHost.config"
$nomRegle = 'SIM retirer X-Powered-By ARR'
$sauvegarde = "C:\backups\arr-$(Get-Date -Format 'yyyyMMdd-HHmm')"
New-Item -ItemType Directory -Force -Path $sauvegarde | Out-Null
Copy-Item $webConfig (Join-Path $sauvegarde 'web.config.avant') -Force
Copy-Item $appHost (Join-Path $sauvegarde 'applicationHost.config.avant') -Force

# Réponse de l'API à travers IIS/ARR : 401 attendu (aucune session).
# Present : l'en-tête figure dans la réponse, même avec une valeur vide.
function Lire-ReponseApi {
  Start-Sleep 3
  try {
    $r = Invoke-WebRequest "http://localhost:8080/api/auth/me?v=$(Get-Random)" -UseBasicParsing -TimeoutSec 20
    return @{ Code = [int]$r.StatusCode; Present = $r.Headers.ContainsKey('X-Powered-By'); Valeur = [string]$r.Headers['X-Powered-By'] }
  } catch {
    $rep = $_.Exception.Response
    if (-not $rep) { return @{ Code = 0; Present = $false; Valeur = '' } }
    return @{ Code = [int]$rep.StatusCode; Present = ($rep.Headers.AllKeys -contains 'X-Powered-By'); Valeur = [string]$rep.Headers['X-Powered-By'] }
  }
}
function Decrire($r) { if ($r.Present) { "API $($r.Code), X-Powered-By présent : '$($r.Valeur)'" } else { "API $($r.Code), X-Powered-By absent" } }
function Api-Ok($r) { $r.Code -in @(401, 429) }
function Tester-Site {
  try { return (Invoke-WebRequest 'http://localhost:8080/' -UseBasicParsing -TimeoutSec 15).StatusCode -eq 200 } catch { return $false }
}
function Lire-WebConfig { $x = New-Object Xml.XmlDocument; $x.PreserveWhitespace = $true; $x.Load($webConfig); return $x }
function Ecrire-WebConfig($x) {
  $ecrivain = New-Object IO.StreamWriter($webConfig, $false, (New-Object Text.UTF8Encoding $false))
  try { $x.Save($ecrivain) } finally { $ecrivain.Dispose() }
}
function Poser-Regle {
  $xml = Lire-WebConfig
  $serveurWeb = $xml.SelectSingleNode('/configuration/system.webServer')
  $rewrite = $serveurWeb.SelectSingleNode('rewrite')
  if (-not $rewrite) { $rewrite = $serveurWeb.AppendChild($xml.CreateElement('rewrite')) }
  $sortantes = $rewrite.SelectSingleNode('outboundRules')
  if (-not $sortantes) { $sortantes = $rewrite.AppendChild($xml.CreateElement('outboundRules')) }
  if ($sortantes.SelectSingleNode("rule[@name='$nomRegle']")) { return }
  $regle = $xml.CreateElement('rule'); $regle.SetAttribute('name', $nomRegle)
  $match = $xml.CreateElement('match'); $match.SetAttribute('serverVariable', 'RESPONSE_X_POWERED_BY'); $match.SetAttribute('pattern', '.+')
  $action = $xml.CreateElement('action'); $action.SetAttribute('type', 'Rewrite'); $action.SetAttribute('value', '')
  [void]$regle.AppendChild($match); [void]$regle.AppendChild($action)
  [void]$sortantes.AppendChild($regle)
  Ecrire-WebConfig $xml
}
function Retirer-Regle {
  $xml = Lire-WebConfig
  $regle = $xml.SelectSingleNode("/configuration/system.webServer/rewrite/outboundRules/rule[@name='$nomRegle']")
  if (-not $regle) { return }
  $sortantes = $regle.ParentNode
  [void]$sortantes.RemoveChild($regle)
  if (-not $sortantes.SelectSingleNode('*')) { [void]$sortantes.ParentNode.RemoveChild($sortantes) }
  Ecrire-WebConfig $xml
}

$initial = Lire-ReponseApi
Write-Output "Départ : $(Decrire $initial)"
if (-not $initial.Present) { Write-Output 'Rien à faire.'; Write-Output "Sauvegarde : $sauvegarde"; return }

# 1. Règle sortante (version masquée).
Poser-Regle
$r1 = Lire-ReponseApi
if ((Tester-Site) -and (Api-Ok $r1) -and -not ($r1.Present -and $r1.Valeur)) {
  Write-Output "Étape 1, règle sortante : $(Decrire $r1)"
} else {
  Copy-Item (Join-Path $sauvegarde 'web.config.avant') $webConfig -Force
  Write-Output "Étape 1, ECHEC : $(Decrire $r1) ; site : $(Tester-Site). web.config précédent remis."
  Write-Output "Sauvegarde : $sauvegarde"; return
}
$webConfigEtape1 = Join-Path $sauvegarde 'web.config.etape1'
Copy-Item $webConfig $webConfigEtape1 -Force

# 2. Réglage d'ARR, puis essai sans la règle.
try {
  Set-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -Name 'arrResponseHeader' -Value $false
} catch {
  Copy-Item (Join-Path $sauvegarde 'applicationHost.config.avant') $appHost -Force
  Write-Output "Étape 2 : réglage arrResponseHeader refusé par IIS ($($_.Exception.Message))."
  Write-Output "Résultat : version d'ARR masquée (en-tête vide), en-tête non supprimé."
  Write-Output "Sauvegarde : $sauvegarde"; return
}
# ARR ne relit ce réglage qu'au redémarrage d'IIS (coupure de quelques secondes).
iisreset | Out-Null
$r2 = Lire-ReponseApi
Write-Output "Étape 2, arrResponseHeader = false (règle encore en place) : $(Decrire $r2)"
Retirer-Regle
$r3 = Lire-ReponseApi
Write-Output "Étape 2, sans la règle : $(Decrire $r3)"
if ((Tester-Site) -and (Api-Ok $r3) -and -not $r3.Present) {
  Write-Output "OK : en-tête X-Powered-By absent des réponses de l'API."
} else {
  # L'en-tête revient sans la règle : on garde la règle (version masquée) et on
  # remet le réglage d'ARR d'origine.
  Copy-Item $webConfigEtape1 $webConfig -Force
  Copy-Item (Join-Path $sauvegarde 'applicationHost.config.avant') $appHost -Force
  iisreset | Out-Null
  $r4 = Lire-ReponseApi
  Write-Output "Sans la règle, l'en-tête revient : règle remise et réglage d'ARR d'origine. État final : $(Decrire $r4)"
  Write-Output "Résultat : version d'ARR masquée (en-tête vide), en-tête non supprimé."
}
Write-Output "Sauvegarde : $sauvegarde"
