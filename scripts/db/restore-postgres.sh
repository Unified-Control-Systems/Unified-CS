#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -lt 1 ]; then
  echo "Usage: $0 <path-to-backup.dump>"
  exit 1
fi

BACKUP_FILE="$1"

if [ ! -f "${BACKUP_FILE}" ]; then
  echo "Backup file not found: ${BACKUP_FILE}"
  exit 1
fi

if [ -f "${BACKUP_FILE}.sha256" ] && command -v sha256sum >/dev/null 2>&1; then
  echo "[restore] Verifying SHA-256 checksum"
  sha256sum -c "${BACKUP_FILE}.sha256"
fi

echo "[restore] Restoring ${BACKUP_FILE}"

if [ -n "${DATABASE_URL:-}" ]; then
  pg_restore --clean --if-exists --no-owner --no-privileges --dbname="${DATABASE_URL}" "${BACKUP_FILE}"
else
  PGHOST="${PGHOST:-127.0.0.1}"
  PGPORT="${PGPORT:-5432}"
  PGUSER="${PGUSER:-unified_cs}"
  PGDATABASE="${PGDATABASE:-unified_cs}"
  export PGHOST PGPORT PGUSER PGDATABASE
  pg_restore --clean --if-exists --no-owner --no-privileges --dbname="${PGDATABASE}" "${BACKUP_FILE}"
fi

echo "[restore] Restore completed"
