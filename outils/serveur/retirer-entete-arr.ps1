# SIM-DGIRD : retrait de l'en-tête « X-Powered-By: ARR/3.0 » (test SENUM, constat V4).
# À lancer en administrateur :
#   powershell -ExecutionPolicy Bypass -File C:\sim-dgird\outils\serveur\retirer-entete-arr.ps1
# ARR ajoute lui-même cet en-tête aux réponses qu'il relaie (/api) : le retirer
# des en-têtes personnalisés d'IIS ne suffit pas, et la page d'accueil (servie
# sans ARR) ne le montre pas. Une règle de réécriture sortante du site
# (URL Rewrite) vide l'en-tête, ce qui le supprime de la réponse.
# Contrôle sur une réponse de l'API ; en cas d'échec, le web.config précédent est remis.
$ErrorActionPreference = 'Stop'
$webConfig = 'C:\sim-dgird\dist\web.config'
$nomRegle = 'SIM retirer X-Powered-By ARR'
$sauvegarde = "C:\backups\arr-$(Get-Date -Format 'yyyyMMdd-HHmm')"
New-Item -ItemType Directory -Force -Path $sauvegarde | Out-Null
Copy-Item $webConfig (Join-Path $sauvegarde 'web.config.avant') -Force

# Réponse de l'API à travers IIS/ARR : 401 attendu (aucune session).
function Lire-ReponseApi {
  try {
    $r = Invoke-WebRequest 'http://localhost:8080/api/auth/me' -UseBasicParsing -TimeoutSec 20
    return @{ Code = [int]$r.StatusCode; Powered = $r.Headers['X-Powered-By'] }
  } catch {
    $rep = $_.Exception.Response
    if (-not $rep) { return @{ Code = 0; Powered = $null } }
    return @{ Code = [int]$rep.StatusCode; Powered = $rep.Headers['X-Powered-By'] }
  }
}
function Tester-Site {
  try { return (Invoke-WebRequest 'http://localhost:8080/' -UseBasicParsing -TimeoutSec 15).StatusCode -eq 200 } catch { return $false }
}

$avant = Lire-ReponseApi
if (-not $avant.Powered) {
  Write-Output "Rien à faire : l'API répond ($($avant.Code)) sans en-tête X-Powered-By."
  return
}

$xml = New-Object Xml.XmlDocument
$xml.PreserveWhitespace = $true
$xml.Load($webConfig)
$serveurWeb = $xml.SelectSingleNode('/configuration/system.webServer')
$rewrite = $serveurWeb.SelectSingleNode('rewrite')
if (-not $rewrite) { $rewrite = $serveurWeb.AppendChild($xml.CreateElement('rewrite')) }
$sortantes = $rewrite.SelectSingleNode('outboundRules')
if (-not $sortantes) { $sortantes = $rewrite.AppendChild($xml.CreateElement('outboundRules')) }
if (-not $sortantes.SelectSingleNode("rule[@name='$nomRegle']")) {
  $regle = $xml.CreateElement('rule'); $regle.SetAttribute('name', $nomRegle)
  $match = $xml.CreateElement('match'); $match.SetAttribute('serverVariable', 'RESPONSE_X_POWERED_BY'); $match.SetAttribute('pattern', '.+')
  $action = $xml.CreateElement('action'); $action.SetAttribute('type', 'Rewrite'); $action.SetAttribute('value', '')
  [void]$regle.AppendChild($match); [void]$regle.AppendChild($action)
  [void]$sortantes.AppendChild($regle)
}
$ecrivain = New-Object IO.StreamWriter($webConfig, $false, (New-Object Text.UTF8Encoding $false))
try { $xml.Save($ecrivain) } finally { $ecrivain.Dispose() }

Start-Sleep 2
$apres = Lire-ReponseApi
if ((Tester-Site) -and $apres.Code -in @(401, 429) -and -not $apres.Powered) {
  Write-Output "OK : en-tête X-Powered-By retiré des réponses de l'API (avant : $($avant.Powered) ; contrôle : $($apres.Code))."
  Write-Output "Sauvegarde : $sauvegarde"
} else {
  Copy-Item (Join-Path $sauvegarde 'web.config.avant') $webConfig -Force
  Write-Output "ECHEC (site : $(Tester-Site) ; API : $($apres.Code) ; X-Powered-By : $($apres.Powered)) : web.config précédent remis."
  Write-Output "Sauvegarde : $sauvegarde"
}
