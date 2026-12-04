﻿# SIM-DGIRD : retrait de l'en-tête « X-Powered-By: ARR/3.0 » (test SENUM, constat V4).
# À lancer en administrateur :
#   powershell -ExecutionPolicy Bypass -File C:\sim-dgird\outils\serveur\retirer-entete-arr.ps1
# ARR ajoute lui-même cet en-tête aux réponses qu'il relaie (/api) : le retirer
# des en-têtes personnalisés d'IIS ne suffit pas, et la page d'accueil (servie
# sans ARR) ne le montre pas.
# 1. Réglage d'ARR prévu pour cela : arrResponseHeader = false (niveau serveur).
# 2. La règle de réécriture sortante de la première version de ce script (qui
#    vidait l'en-tête sans le supprimer) est retirée du web.config du site.
# Contrôle sur une réponse de l'API : l'en-tête doit être absent, même vide.
# En cas d'échec, la configuration précédente est remise.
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
  try {
    $r = Invoke-WebRequest 'http://localhost:8080/api/auth/me' -UseBasicParsing -TimeoutSec 20
    return @{ Code = [int]$r.StatusCode; Present = $r.Headers.ContainsKey('X-Powered-By'); Valeur = $r.Headers['X-Powered-By'] }
  } catch {
    $rep = $_.Exception.Response
    if (-not $rep) { return @{ Code = 0; Present = $false; Valeur = $null } }
    return @{ Code = [int]$rep.StatusCode; Present = ($rep.Headers.AllKeys -contains 'X-Powered-By'); Valeur = $rep.Headers['X-Powered-By'] }
  }
}
function Tester-Site {
  try { return (Invoke-WebRequest 'http://localhost:8080/' -UseBasicParsing -TimeoutSec 15).StatusCode -eq 200 } catch { return $false }
}
function Remettre-Configuration {
  Copy-Item (Join-Path $sauvegarde 'applicationHost.config.avant') $appHost -Force
  Copy-Item (Join-Path $sauvegarde 'web.config.avant') $webConfig -Force
}

$avant = Lire-ReponseApi
if (-not $avant.Present) {
  Write-Output "Rien à faire : l'API répond ($($avant.Code)) sans en-tête X-Powered-By."
  return
}

# 1. Réglage d'ARR.
try {
  Set-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -Name 'arrResponseHeader' -Value $false
} catch {
  Remettre-Configuration
  Write-Output "ECHEC : réglage arrResponseHeader refusé par IIS ($($_.Exception.Message)). Configuration précédente remise."
  return
}

# 2. Retrait de la règle sortante (inutile une fois l'en-tête supprimé par ARR).
$xml = New-Object Xml.XmlDocument
$xml.PreserveWhitespace = $true
$xml.Load($webConfig)
$regle = $xml.SelectSingleNode("/configuration/system.webServer/rewrite/outboundRules/rule[@name='$nomRegle']")
if ($regle) {
  $sortantes = $regle.ParentNode
  [void]$sortantes.RemoveChild($regle)
  if (-not $sortantes.SelectSingleNode('*')) { [void]$sortantes.ParentNode.RemoveChild($sortantes) }
  $ecrivain = New-Object IO.StreamWriter($webConfig, $false, (New-Object Text.UTF8Encoding $false))
  try { $xml.Save($ecrivain) } finally { $ecrivain.Dispose() }
}

Start-Sleep 3
$apres = Lire-ReponseApi
if ((Tester-Site) -and $apres.Code -in @(401, 429) -and -not $apres.Present) {
  Write-Output "OK : en-tête X-Powered-By absent des réponses de l'API (avant : '$($avant.Valeur)' ; contrôle : $($apres.Code))."
} else {
  Remettre-Configuration
  Write-Output "ECHEC (site : $(Tester-Site) ; API : $($apres.Code) ; X-Powered-By présent : $($apres.Present)) : configuration précédente remise."
}
Write-Output "Sauvegarde : $sauvegarde"
