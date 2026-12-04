param(
  [string]$BackupDir = ".\backups\postgres",
  [int]$RetentionDays = 14,
  [string]$ContainerName = "unified-cs-postgres",
  [string]$PgUser = "unified_cs",
  [string]$PgDatabase = "unified_cs"
)

$ErrorActionPreference = "Stop"

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
$backupFile = Join-Path $BackupDir "unified_cs_$timestamp.dump"

Write-Host "[backup] Starting PostgreSQL backup from container '$ContainerName' -> $backupFile"

docker exec $ContainerName pg_dump -U $PgUser -d $PgDatabase --format=custom --compress=9 --no-owner --no-privileges > $backupFile

if ($LASTEXITCODE -ne 0) {
  throw "pg_dump failed with exit code $LASTEXITCODE"
}

$hash = (Get-FileHash -Path $backupFile -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $(Split-Path -Leaf $backupFile)" | Out-File -FilePath "$backupFile.sha256" -Encoding ascii

$cutoff = (Get-Date).AddDays(-$RetentionDays)
Get-ChildItem -Path $BackupDir -Filter "unified_cs_*.dump*" |
  Where-Object { $_.LastWriteTime -lt $cutoff } |
  ForEach-Object {
    Write-Host "[backup] Removing expired backup: $($_.Name)"
    Remove-Item -Force $_.FullName
  }

Write-Host "[backup] Completed successfully: $backupFile"
