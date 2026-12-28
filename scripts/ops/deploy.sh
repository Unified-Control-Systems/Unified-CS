#!/usr/bin/env bash
# Updates this server to the given images. cd-staging.yml sends it over SSH:
#   ssh user@server "API_IMAGE=... WEB_IMAGE=... bash -s -- /opt/unified-cs" < scripts/ops/deploy.sh
# It also runs on the server itself. The folder needs docker-compose.prod.yml and .env.
set -euo pipefail

# Everything is in a function that is read completely before it starts, and no
# command gets this script's input. Otherwise the first command that reads its
# input would swallow the steps after it, and the rest would silently not run.
main() {
  cd "${1:-.}"
  export API_IMAGE="${API_IMAGE:?API_IMAGE must be set}"
  export WEB_IMAGE="${WEB_IMAGE:?WEB_IMAGE must be set}"
  local backup_dir="${BACKUP_DIR:-./backups/postgres}"
  local retention_days="${RETENTION_DAYS:-14}"
  local backup
  backup="${backup_dir}/unified_cs_$(date -u +%Y%m%dT%H%M%SZ).dump"
  local compose=(docker compose -f docker-compose.prod.yml)

  echo "[deploy] Pulling ${API_IMAGE} and ${WEB_IMAGE}"
  "${compose[@]}" pull api web

  "${compose[@]}" up -d --wait postgres redis

  # A failed backup stops the deployment before anything has changed.
  echo "[deploy] Backing up the database to ${backup}"
  (
    umask 077
    mkdir -p "${backup_dir}"
    # shellcheck disable=SC2016 # expanded inside the container
    "${compose[@]}" exec -T postgres sh -c \
      'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-privileges' \
      > "${backup}.partial"
    mv "${backup}.partial" "${backup}"
  )
  find "${backup_dir}" -type f -name 'unified_cs_*.dump' -mtime "+${retention_days}" -delete

  echo "[deploy] Applying database migrations"
  "${compose[@]}" run --rm -T api \
    npx prisma migrate deploy --config prisma7.config.ts

  echo "[deploy] Starting the new version"
  "${compose[@]}" up -d --wait --wait-timeout 180 api web

  echo "[deploy] Done"
}

main "$@" < /dev/null
