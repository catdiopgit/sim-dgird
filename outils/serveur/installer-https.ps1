# SIM-DGIRD - Installation du certificat HTTPS (*.sec.gouv.sn, RapidSSL, valable jusqu'au 14/04/2027)
# A lancer en administrateur, depuis le dossier qui contient ce script :
#   powershell -ExecutionPolicy Bypass -File C:\certificat-https-2026\installer-https.ps1
# Etapes : sauvegarde -> import du certificat -> liaison IIS 443 -> pare-feu 443 ->
# redirection HTTP vers HTTPS -> cookie de session Secure -> tests.
# En cas d'echec d'un test, la liaison 443, le web.config et le .env d'origine sont remis.
param([string]$Domaine = 'sim-dgird.sec.gouv.sn')
$ErrorActionPreference = 'Stop'
Import-Module WebAdministration

$ici = Split-Path -Parent $MyInvocation.MyCommand.Path
$app = 'C:\sim-dgird'
$webConfig = Join-Path $app 'dist\web.config'
$envFichier = Join-Path $app '.env'
function Ecrire($m, $c = 'Gray') { Write-Host $m -ForegroundColor $c }

# 0. Controles
foreach ($f in 'sec-gouv-sn-2026.pfx', 'certificat-mdp.txt', 'rapidssl-intermediaire.crt') {
  if (-not (Test-Path (Join-Path $ici $f))) { Ecrire "ECHEC : fichier absent : $f" Red; exit 1 }
}
foreach ($f in $webConfig, $envFichier) { if (-not (Test-Path $f)) { Ecrire "ECHEC : fichier absent : $f" Red; exit 1 } }
$site = Get-Website | Where-Object { $_.Bindings.Collection | Where-Object { $_.protocol -eq 'http' -and $_.bindingInformation -match ':8080:' } } | Select-Object -First 1
if (-not $site) { Ecrire 'ECHEC : aucun site IIS ne porte la liaison 8080 (site SIM introuvable).' Red; exit 1 }
Ecrire "Site SIM : $($site.Name)" Cyan
$autre443 = Get-Website | Where-Object { $_.Name -ne $site.Name -and ($_.Bindings.Collection | Where-Object { $_.protocol -eq 'https' -and $_.bindingInformation -match ':443:' }) }
if ($autre443) { Ecrire "ECHEC : le site IIS '$($autre443[0].Name)' utilise deja le port 443. Rien n'a ete modifie." Red; exit 1 }

# 1. Sauvegarde
$sauvegarde = "C:\backups\https-$(Get-Date -Format 'yyyyMMdd-HHmm')"
New-Item -ItemType Directory -Force $sauvegarde | Out-Null
Copy-Item $webConfig (Join-Path $sauvegarde 'web.config.avant') -Force
Copy-Item $envFichier (Join-Path $sauvegarde 'env.avant') -Force
Ecrire "Sauvegarde : $sauvegarde" Gray

# 2. Certificat (cle non exportable) + intermediaire RapidSSL
$mdp = ConvertTo-SecureString ((Get-Content (Join-Path $ici 'certificat-mdp.txt') -Raw).Trim()) -AsPlainText -Force
$cert = Import-PfxCertificate -FilePath (Join-Path $ici 'sec-gouv-sn-2026.pfx') -CertStoreLocation Cert:\LocalMachine\My -Password $mdp |
  Where-Object { $_.HasPrivateKey } | Select-Object -First 1
if (-not $cert) { Ecrire 'ECHEC : certificat importe sans cle privee.' Red; exit 1 }
Import-Certificate -FilePath (Join-Path $ici 'rapidssl-intermediaire.crt') -CertStoreLocation Cert:\LocalMachine\CA | Out-Null
$empreinte = $cert.Thumbprint
Ecrire "Certificat importe : $($cert.Subject), expire le $($cert.NotAfter.ToString('dd/MM/yyyy')), empreinte $empreinte" Green

$liaisonAjoutee = $false
function Revenir-Arriere($raison) {
  Ecrire "ECHEC : $raison - retour en arriere..." Red
  if ($script:liaisonAjoutee) {
    Remove-WebBinding -Name $site.Name -Protocol https -Port 443 -IPAddress '*' -ErrorAction SilentlyContinue
    Remove-Item 'IIS:\SslBindings\0.0.0.0!443' -ErrorAction SilentlyContinue
  }
  Copy-Item (Join-Path $sauvegarde 'web.config.avant') $webConfig -Force
  Copy-Item (Join-Path $sauvegarde 'env.avant') $envFichier -Force
  Restart-Service SimDgirdApi; Start-Sleep 5
  Ecrire "Configuration d'origine remise (le certificat reste dans le magasin, sans effet). Sauvegarde : $sauvegarde" Yellow
  exit 1
}

try {
  # 3. Liaison HTTPS 443 (toutes adresses, sans nom d'hote : certificat generique *.sec.gouv.sn)
  $liaison = Get-WebBinding -Name $site.Name -Protocol https -Port 443
  if (-not $liaison) { New-WebBinding -Name $site.Name -Protocol https -Port 443 -IPAddress '*'; $script:liaisonAjoutee = $true
    $liaison = Get-WebBinding -Name $site.Name -Protocol https -Port 443 }
  $liaison.AddSslCertificate($empreinte, 'My')
  Ecrire 'Liaison https *:443 active avec le certificat.' Green

  # 4. Pare-feu
  if (-not (Get-NetFirewallRule -DisplayName 'SIM-DGIRD Web HTTPS 443' -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName 'SIM-DGIRD Web HTTPS 443' -Direction Inbound -Protocol TCP -LocalPort 443 -Action Allow -Profile Any | Out-Null
    Ecrire 'Regle de pare-feu "SIM-DGIRD Web HTTPS 443" creee.' Green
  }

  # 5. Redirection HTTP -> https://<domaine> (sauf localhost / 127.0.0.1 : scripts de deploiement)
  $xml = New-Object Xml.XmlDocument; $xml.PreserveWhitespace = $true; $xml.Load($webConfig)
  $regles = $xml.SelectSingleNode('/configuration/system.webServer/rewrite/rules')
  if (-not $regles) { throw 'web.config : section rewrite/rules introuvable' }
  $existante = $regles.SelectSingleNode("rule[@name='Redirection HTTPS']"); if ($existante) { $regles.RemoveChild($existante) | Out-Null }
  $frag = $xml.CreateDocumentFragment()
  $frag.InnerXml = @"
<rule name="Redirection HTTPS" stopProcessing="true">
          <match url="(.*)" />
          <conditions logicalGrouping="MatchAll">
            <add input="{HTTPS}" pattern="^OFF$" />
            <add input="{HTTP_HOST}" pattern="^(localhost|127\.0\.0\.1)(:\d+)?$" negate="true" />
          </conditions>
          <action type="Redirect" url="https://$Domaine/{R:1}" redirectType="Found" />
        </rule>
"@
  $regles.InsertBefore($frag, $regles.FirstChild) | Out-Null
  $xml.Save($webConfig)
  Ecrire "Redirection http -> https://$Domaine ajoutee au web.config." Green

  # 6. Cookie de session Secure
  $utf8 = New-Object Text.UTF8Encoding $false
  $texte = [IO.File]::ReadAllText($envFichier)
  if ($texte -match '(?m)^COOKIE_SECURE=.*$') { $texte = $texte -replace '(?m)^COOKIE_SECURE=.*$', 'COOKIE_SECURE=true' }
  else { $texte = $texte.TrimEnd("`r", "`n") + "`r`nCOOKIE_SECURE=true`r`n" }
  [IO.File]::WriteAllText($envFichier, $texte, $utf8)
  Restart-Service SimDgirdApi
  Ecrire 'COOKIE_SECURE=true, service SimDgirdApi redemarre.' Green
} catch { Revenir-Arriere $_.Exception.Message }

# 7. Tests
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$script:certVu = $null
[Net.ServicePointManager]::ServerCertificateValidationCallback = { param($s, $c, $ch, $e) $script:certVu = $c.GetCertHashString(); $true }
function Requete($url, $methode = 'GET', $hote = $null) {
  try {
    $r = [Net.HttpWebRequest]::Create($url); $r.Method = $methode; $r.AllowAutoRedirect = $false; $r.Timeout = 15000
    if ($hote) { $r.Host = $hote }
    if ($methode -eq 'POST') { $r.ContentType = 'application/json'; $o = [Text.Encoding]::UTF8.GetBytes('{"email":"verification@sim.local","password":"x"}')
      $r.ContentLength = $o.Length; $flux = $r.GetRequestStream(); $flux.Write($o, 0, $o.Length); $flux.Close() }
    $rep = $r.GetResponse(); $res = @{ code = [int]$rep.StatusCode; location = $rep.Headers['Location'] }; $rep.Close(); return $res
  } catch [Net.WebException] {
    if ($_.Exception.Response) { $rep = $_.Exception.Response; $res = @{ code = [int]$rep.StatusCode; location = $rep.Headers['Location'] }; $rep.Close(); return $res }
    return @{ code = "sans reponse ($($_.Exception.Message))"; location = $null }
  }
}
$api = $null; $limite = (Get-Date).AddSeconds(90)
do { Start-Sleep 5; $api = (Requete 'https://localhost/api/auth/login' 'POST').code } while ($api -ne 401 -and $api -ne 429 -and (Get-Date) -lt $limite)
$page = (Requete 'https://localhost/').code
$certOk = ($script:certVu -eq $empreinte)
$deploiement = (Requete 'http://localhost:8080/api/auth/login' 'POST').code
$redir = Requete "http://localhost:8080/connexion" 'GET' $Domaine   # requete http adressee au domaine
[Net.ServicePointManager]::ServerCertificateValidationCallback = $null

Ecrire ''
Ecrire "Page en HTTPS             : $page (attendu 200)"
Ecrire "API en HTTPS              : $api (attendu 401)"
Ecrire "Certificat presente       : $(if ($certOk) { 'le bon' } else { "AUTRE ($script:certVu)" })"
Ecrire "API pour deployer.ps1     : $deploiement (attendu 401, http://localhost:8080)"
Ecrire "Redirection http://$Domaine : $($redir.code) -> $($redir.location)"
if (-not ($page -eq 200 -and ($api -eq 401 -or $api -eq 429) -and $certOk -and ($deploiement -eq 401 -or $deploiement -eq 429) -and $redir.code -eq 302 -and $redir.location -like "https://$Domaine/*")) {
  Revenir-Arriere 'un des tests ci-dessus a echoue'
}

$dns = Resolve-DnsName $Domaine -Type A -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress } | Select-Object -First 1
Ecrire ''
Ecrire "HTTPS ACTIF - https://$Domaine (DNS vu du serveur : $(if ($dns) { $dns.IPAddress } else { 'non resolu' }))" Green
Ecrire "Sauvegarde : $sauvegarde. Supprimez maintenant le dossier $ici (il contient la cle privee)." Yellow
