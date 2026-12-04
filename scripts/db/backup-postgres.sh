#!/usr/bin/env bash
set -euo pipefail

# Automated PostgreSQL backup with compression, SHA-256 verification, and retention rotation.
# Usage:
#   DATABASE_URL="postgresql://..." ./scripts/db/backup-postgres.sh
#   OR set PGHOST, PGPORT, PGUSER, PGDATABASE, PGPASSWORD

BACKUP_DIR="${BACKUP_DIR:-./backups/postgres}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_FILE="${BACKUP_DIR}/unified_cs_${TIMESTAMP}.dump"

mkdir -p "${BACKUP_DIR}"

echo "[backup] Starting PostgreSQL backup -> ${BACKUP_FILE}"

if [ -n "${DATABASE_URL:-}" ]; then
  pg_dump "${DATABASE_URL}" --format=custom --compress=9 --no-owner --no-privileges --file="${BACKUP_FILE}"
else
  PGHOST="${PGHOST:-127.0.0.1}"
  PGPORT="${PGPORT:-5432}"
  PGUSER="${PGUSER:-unified_cs}"
  PGDATABASE="${PGDATABASE:-unified_cs}"
  export PGHOST PGPORT PGUSER PGDATABASE
  pg_dump --format=custom --compress=9 --no-owner --no-privileges --file="${BACKUP_FILE}"
fi

if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "${BACKUP_FILE}" > "${BACKUP_FILE}.sha256"
elif command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "${BACKUP_FILE}" > "${BACKUP_FILE}.sha256"
fi

echo "[backup] Pruning backups older than ${RETENTION_DAYS} days in ${BACKUP_DIR}"
find "${BACKUP_DIR}" -type f \( -name "unified_cs_*.dump" -o -name "unified_cs_*.dump.sha256" \) -mtime "+${RETENTION_DAYS}" -delete

echo "[backup] Completed successfully: ${BACKUP_FILE}"
