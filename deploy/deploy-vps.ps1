<#
.SYNOPSIS
  Déploie une nouvelle version de SIM-DGIRD sur le VPS à partir d'un ZIP.

.DESCRIPTION
  Automatise la procédure de DEPLOYMENT.md §9 :
    1. arrêt du service API (NSSM) ;
    2. sauvegarde du .env, renommage de l'installation actuelle en <AppDir>-old ;
    3. extraction du ZIP, restauration du .env, du web.config et des logs ;
    4. npm install, build frontend, build backend, migrations TypeORM en attente ;
    5. redémarrage du service et vérification que l'API répond.
  En cas d'échec après le renommage, l'ancienne version est remise en place
  et le service relancé automatiquement (les migrations déjà appliquées ne
  sont pas annulées).

  Installation (une seule fois) : copier ce script à la racine du disque,
  par exemple D:\deploy-sim-dgird.ps1. Ensuite, à chaque mise à jour :
  déposer le ZIP à côté du script puis, dans un PowerShell administrateur :

    powershell -ExecutionPolicy Bypass -File D:\deploy-sim-dgird.ps1

.PARAMETER ZipPath
  ZIP à déployer. Par défaut : le plus récent sim-dgird-deploy*.zip situé
  dans le dossier du script.

.PARAMETER Force
  Ne pas demander de confirmation avant de déployer.
#>
[CmdletBinding()]
param(
  [string]$ZipPath,
  [string]$AppDir = 'D:\sim-dgird',
  [string]$ServiceName = 'SimDgirdApi',
  [int]$ApiPort = 3001,
  [switch]$Force
)

$ErrorActionPreference = 'Stop'

$OldDir = "$AppDir-old"
$EnvBackup = "$AppDir.env.backup"
$Horodatage = Get-Date -Format 'yyyyMMdd-HHmmss'
$LogDir = "$AppDir-deploy-logs"
$ArchiveDir = "$AppDir-deploy-archives"

function Etape([string]$texte) {
  Write-Host ''
  Write-Host "==> $texte" -ForegroundColor Cyan
}

function Executer([string]$commande, [string[]]$arguments) {
  Write-Host "    $commande $($arguments -join ' ')" -ForegroundColor DarkGray
  & $commande @arguments
  if ($LASTEXITCODE -ne 0) {
    throw "'$commande $($arguments -join ' ')' a échoué (code $LASTEXITCODE)."
  }
}

function Arreter-Service {
  $service = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
  if ($null -eq $service) { throw "Service '$ServiceName' introuvable." }
  if ($service.Status -ne 'Stopped') {
    Stop-Service -Name $ServiceName -Force
    $service.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(60))
  }
}

function Demarrer-Service {
  Start-Service -Name $ServiceName
  (Get-Service -Name $ServiceName).WaitForStatus('Running', [TimeSpan]::FromSeconds(60))
}

function Attendre-Api {
  # L'API est considérée comme démarrée dès que le port répond, quel que
  # soit le code HTTP (un 401/404 prouve que NestJS tourne).
  for ($i = 0; $i -lt 30; $i++) {
    try {
      $client = New-Object System.Net.Sockets.TcpClient
      $client.Connect('localhost', $ApiPort)
      $client.Close()
      return $true
    } catch {
      Start-Sleep -Seconds 2
    }
  }
  return $false
}

# --- Vérifications préalables (rien n'est modifié avant la confirmation) ---

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { throw 'Ce script doit être lancé depuis un PowerShell administrateur (arrêt/démarrage du service).' }

if (-not $ZipPath) {
  $zip = Get-ChildItem -Path $PSScriptRoot -Filter 'sim-dgird-deploy*.zip' -File |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($null -eq $zip) { throw "Aucun fichier sim-dgird-deploy*.zip trouvé dans $PSScriptRoot." }
  $ZipPath = $zip.FullName
}
if (-not (Test-Path $ZipPath -PathType Leaf)) { throw "ZIP introuvable : $ZipPath" }
if (-not (Test-Path $AppDir)) { throw "Installation actuelle introuvable : $AppDir" }
if (-not (Test-Path "$AppDir\.env")) { throw "Fichier $AppDir\.env introuvable : il doit exister avant une mise à jour." }
if (-not (Get-Service -Name $ServiceName -ErrorAction SilentlyContinue)) { throw "Service '$ServiceName' introuvable." }

$zipInfo = Get-Item $ZipPath
Write-Host ''
Write-Host 'Déploiement SIM-DGIRD' -ForegroundColor Green
Write-Host "  ZIP          : $($zipInfo.FullName) ($([math]::Round($zipInfo.Length / 1MB, 1)) Mo, $($zipInfo.LastWriteTime))"
Write-Host "  Installation : $AppDir"
Write-Host "  Service      : $ServiceName"
if (Test-Path $OldDir) {
  Write-Host "  Attention    : la sauvegarde précédente $OldDir sera supprimée." -ForegroundColor Yellow
}
if (-not $Force) {
  $reponse = Read-Host 'Lancer le déploiement ? (O/N)'
  if ($reponse -notmatch '^[oOyY]') { Write-Host 'Déploiement annulé.'; exit 0 }
}

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$journal = Join-Path $LogDir "deploy-$Horodatage.log"
Start-Transcript -Path $journal | Out-Null

$renomme = $false
try {
  Etape 'Suppression de la sauvegarde précédente'
  if (Test-Path $OldDir) { Remove-Item -Recurse -Force $OldDir }

  Etape "Arrêt du service $ServiceName"
  Arreter-Service

  Etape 'Sauvegarde du .env et de l''installation actuelle'
  Copy-Item "$AppDir\.env" $EnvBackup -Force
  Rename-Item $AppDir $OldDir
  $renomme = $true

  Etape 'Extraction du ZIP'
  Expand-Archive -Path $ZipPath -DestinationPath $AppDir
  if (-not (Test-Path "$AppDir\package.json")) {
    throw "package.json absent à la racine de $AppDir : le ZIP doit être produit par 'git archive' (sans dossier parent)."
  }

  Etape 'Restauration du .env, du web.config et des logs'
  Copy-Item $EnvBackup "$AppDir\.env" -Force
  if (-not (Test-Path "$AppDir\public\web.config")) {
    # web.config n'est pas versionné : on reprend celui de l'installation
    # précédente pour que Vite le recopie dans dist/ au build.
    $ancien = @("$OldDir\public\web.config", "$OldDir\dist\web.config") | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $ancien) { throw 'web.config introuvable dans le ZIP comme dans l''installation précédente.' }
    Copy-Item $ancien "$AppDir\public\web.config"
    Write-Host "    web.config repris de $ancien"
  }
  if (Test-Path "$OldDir\logs") {
    Copy-Item "$OldDir\logs" "$AppDir\logs" -Recurse
  } else {
    New-Item -ItemType Directory -Path "$AppDir\logs" | Out-Null
  }
  if (Test-Path "$OldDir\node_modules") {
    # Repartir des dépendances déjà installées : npm install n'ajoute alors
    # que les nouvelles, ce qui est bien plus rapide.
    Write-Host '    Copie de node_modules depuis l''installation précédente...'
    & robocopy "$OldDir\node_modules" "$AppDir\node_modules" /E /MT:16 /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Copie de node_modules échouée (robocopy code $LASTEXITCODE)." }
  }

  Push-Location $AppDir
  try {
    Etape 'Installation des dépendances'
    Executer 'npm.cmd' @('install')

    Etape 'Build du frontend'
    Executer 'npm.cmd' @('run', 'build')

    Etape 'Build du backend'
    Executer 'npm.cmd' @('run', 'server:build')

    Etape 'Migrations TypeORM en attente'
    Executer 'npm.cmd' @('run', 'migration:run')
  } finally {
    Pop-Location
  }

  foreach ($fichier in @("$AppDir\dist\index.html", "$AppDir\dist\web.config", "$AppDir\dist-server\main.js")) {
    if (-not (Test-Path $fichier)) { throw "Fichier attendu absent après le build : $fichier" }
  }

  Etape "Démarrage du service $ServiceName"
  Demarrer-Service
  if (-not (Attendre-Api)) { throw "L'API ne répond pas sur le port $ApiPort (voir $AppDir\logs)." }

  New-Item -ItemType Directory -Force -Path $ArchiveDir | Out-Null
  Move-Item $ZipPath (Join-Path $ArchiveDir "$($zipInfo.BaseName)-$Horodatage.zip")

  Write-Host ''
  Write-Host 'Déploiement terminé : l''API répond.' -ForegroundColor Green
  Write-Host "  - Vérifier l'application dans le navigateur (DEPLOYMENT.md §8)."
  Write-Host "  - Ancienne version conservée dans $OldDir (supprimée au prochain déploiement)."
  Write-Host "  - ZIP archivé dans $ArchiveDir, journal : $journal"
} catch {
  Write-Host ''
  Write-Host "ERREUR : $($_.Exception.Message)" -ForegroundColor Red
  if ($renomme) {
    Write-Host 'Retour à la version précédente...' -ForegroundColor Yellow
    try {
      Arreter-Service
      if (Test-Path $AppDir) { Rename-Item $AppDir "$AppDir-echec-$Horodatage" }
      Rename-Item $OldDir $AppDir
      Demarrer-Service
      Write-Host "Version précédente remise en place et service relancé. Version en échec conservée dans $AppDir-echec-$Horodatage." -ForegroundColor Yellow
      Write-Host 'Si une migration a été appliquée avant l''échec, elle n''a pas été annulée (npm run migration:revert si nécessaire).' -ForegroundColor Yellow
    } catch {
      Write-Host "Le retour arrière a échoué : $($_.Exception.Message)" -ForegroundColor Red
      Write-Host "À faire à la main : renommer $OldDir en $AppDir puis 'net start $ServiceName'." -ForegroundColor Red
    }
  } else {
    try { Demarrer-Service } catch { Write-Host "Relancer le service à la main : net start $ServiceName" -ForegroundColor Red }
  }
  Write-Host "Journal : $journal"
  Stop-Transcript | Out-Null
  exit 1
}
Stop-Transcript | Out-Null
