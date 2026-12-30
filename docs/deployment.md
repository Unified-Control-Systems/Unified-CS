# Deployment guide

For development, follow [Getting started](../README.md#getting-started).

There is no staging or production server yet. The images are built and published
by GitHub Actions, but **the steps on a server below have not been tried**. Test
them before relying on them.

```mermaid
flowchart LR
    Dev[Push to main] --> CI[CI: lint, tests, build]
    Dev --> CD[CD: build images]
    CD --> GHCR[(GitHub Container Registry)]
    CD -->|"SSH, when configured"| Server
    GHCR --> Server
    subgraph Server["Server with Docker Compose"]
        Proxy[HTTPS proxy, to be added] --> Web[web :3000]
        Web --> API[api :4000]
        API --> PG[(postgres)]
        API --> Redis[(redis)]
        API --> Vol[(uploads volume)]
    end
```

## Install on a server

You need Docker with Compose, a copy of the repository, and an HTTPS proxy.

1. In the repository folder create `.env` with at least `POSTGRES_PASSWORD`,
   `JWT_ACCESS_SECRET` and `WEB_APP_URL`. Make each secret with
   `openssl rand -hex 32`. Let only the deploying user read the file.
2. Build and start the database, then migrate, then start the rest.

   ```bash
   docker compose -f docker-compose.prod.yml build
   docker compose -f docker-compose.prod.yml up -d postgres redis
   docker compose -f docker-compose.prod.yml run --rm api \
     npx prisma migrate deploy --config prisma7.config.ts
   docker compose -f docker-compose.prod.yml up -d api web
   ```

3. Put an HTTPS proxy (such as Caddy or nginx) in front of port 3000. It is
   required: browsers do not keep the sign-in cookies over plain HTTP. Only the
   web app has to be public. Close port 4000 in the firewall; Compose publishes
   it.
4. Open `/register` and create the first organization. This needs
   [email](#email). Do **not** run the seed: it creates an administrator with a
   publicly known password.

To update: back up, get the new code, and repeat step 2. Migrations only go
forward. To go back, start the earlier images; if a migration is the problem,
restore the backup.

## Environment variables

`docker-compose.prod.yml` reads these from `.env`. Never commit that file.

| Variable                                                                            | Meaning                                                                                                                                                      | Default        |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| `POSTGRES_PASSWORD`                                                                 | Database password. **Required**. Use letters and digits only, as it becomes part of a URL                                                                    |                |
| `JWT_ACCESS_SECRET`                                                                 | Signs access tokens, at least 32 characters. **Required**                                                                                                    |                |
| `WEB_APP_URL`                                                                       | Public address of the web app, used in emailed links                                                                                                         |                |
| `POSTGRES_USER`, `POSTGRES_DB`                                                      | Database user and name                                                                                                                                       | `unified_cs`   |
| `API_PORT`, `WEB_PORT`                                                              | Published ports                                                                                                                                              | `4000`, `3000` |
| `API_IMAGE`, `WEB_IMAGE`                                                            | Images to run                                                                                                                                                | Built locally  |
| `NEXT_PUBLIC_API_URL`                                                               | Fallback API address built into the web image. Compose sets `API_URL`, which wins                                                                            |                |
| `TRUST_PROXY`                                                                       | Proxies whose `X-Forwarded-For` the API believes: a hop count or addresses; `true` is refused                                                                | `uniquelocal`  |
| `STORAGE_DRIVER`                                                                    | `local` or `s3`                                                                                                                                              | `local`        |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | S3 storage                                                                                                                                                   |                |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`  | Outgoing email                                                                                                                                               |                |
| `CORS_ORIGINS`                                                                      | Other websites whose pages may call the API, such as `https://app.example.com`, comma separated. The web app does not need it. A wrong value stops the start | None           |
| `API_DOCS`                                                                          | `true` shows Swagger UI at `/api/docs`                                                                                                                       | Off            |
| `LOG_LEVEL`                                                                         | Detail of the logs                                                                                                                                           | `info`         |
| `ALERT_WEBHOOK_URL`                                                                 | Receives server errors                                                                                                                                       |                |

Without Compose, the API also reads `DATABASE_URL`, `PORT`, `UPLOAD_DIR`,
`REDIS_URL` or `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` and `REDIS_DB`, and
`S3_FORCE_PATH_STYLE`. Compose does not pass the last one on, so S3 services that
need it require a change there.

`JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN` and `JWT_REFRESH_SECRET`
appear in the configuration files but have no effect. Token
lifetimes are fixed at 15 minutes and 7 days.

## Email

Email is not configured yet. It needs an account with any SMTP provider: set
`SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` and `WEB_APP_URL`.
Production requires encryption: STARTTLS on port 587, or `SMTP_SECURE=true` with
port 465.

Without it, in production, registration, email verification, "forgot password"
and emailed invitations answer 503. Administrators can still copy invitation and
password reset links from the web app.

In development without SMTP, the API writes each message with its link to its log.

## Staging workflow

`.github/workflows/cd-staging.yml` runs on every push to `main`. It publishes
`unified-cs-api` and `unified-cs-web` to the GitHub Container Registry, then
deploys over SSH. The deployment is skipped until both `STAGING_DEPLOY_HOST` and
`STAGING_SSH_KEY` exist in the repository settings.

| Name                          | Kind     | Meaning                                |
| ----------------------------- | -------- | -------------------------------------- |
| `STAGING_DEPLOY_HOST`         | Variable | Server address                         |
| `STAGING_SSH_KEY`             | Secret   | Private key of the deploying user      |
| `STAGING_DEPLOY_USER`         | Variable | User, `deploy` if unset                |
| `STAGING_DEPLOY_DIR`          | Variable | Folder, `/opt/unified-cs` if unset     |
| `STAGING_WEB_URL`             | Variable | Address shown in GitHub                |
| `STAGING_API_HEALTH_URL`      | Variable | Health address checked after deploying |
| `STAGING_NEXT_PUBLIC_API_URL` | Variable | API address built into the web image   |
| `STAGING_ALERT_WEBHOOK_URL`   | Secret   | Receives a failed health check         |

The server must already have Docker, `docker-compose.prod.yml` and `.env` in that
folder, and access to the registry. The workflow does not copy them, so update
the Compose file on the server when it changes in the repository.

The workflow sends [`scripts/ops/deploy.sh`](../scripts/ops/deploy.sh) to the
server. It stops at the first step that fails:

1. Pull the images of this commit.
2. Start the database and Redis, and wait for them.
3. Back up the database to `backups/postgres`, and delete backups older than 14
   days. Uploaded files are not included.
4. Apply the migrations.
5. Start the API and web app, and wait until both are healthy.

The script was tried on a development machine with a local registry: a first
installation, an update, and failures. The connection over SSH and the GitHub
registry have not been tried, because there is no server.

## Backup and restore

Nothing is scheduled; only a staging deployment backs up the database. Back up both the database and the uploaded files; one is
incomplete without the other. Redis need not be backed up.

```bash
# Database
docker compose -f docker-compose.prod.yml exec -T postgres \
  pg_dump -U unified_cs -d unified_cs --format=custom --no-owner --no-privileges \
  > unified_cs.dump

# Uploaded files, with local storage
docker compose -f docker-compose.prod.yml cp api:/app/storage ./storage-backup
```

Restoring **replaces the current data**. Stop the API first.

```bash
docker compose -f docker-compose.prod.yml stop api web
docker compose -f docker-compose.prod.yml exec -T postgres \
  pg_restore -U unified_cs -d unified_cs --clean --if-exists --no-owner --no-privileges \
  < unified_cs.dump
docker compose -f docker-compose.prod.yml up -d api web
```

The two database commands were tried once against a development database in a
PostgreSQL 17 container: deleted rows came back. The complete procedure, with the
production file and uploaded files, has not been tried. Practise it before you
need it.

Where the PostgreSQL 17 client tools are installed and the database is reachable,
the scripts do the same and add a checksum and a retention of 14 days:

```bash
DATABASE_URL="postgresql://..." bash scripts/db/backup-postgres.sh
DATABASE_URL="postgresql://..." bash scripts/db/restore-postgres.sh backups/postgres/<file>.dump
```

Run both from the same folder, because the checksum file stores the relative path.
`BACKUP_DIR` and `RETENTION_DAYS` change the defaults. Keep copies on another
machine: a backup on the same server is lost with it.

## Monitoring

- `GET /api/v1/health` shows whether the database and Redis answer. It returns
  HTTP 200 even when `status` is `degraded`, so check the content.
- `node scripts/ops/health-monitor.mjs` does this, and exits with an error when
  something is wrong. Run it on a schedule. It reads `API_HEALTH_URL`,
  `ALERT_WEBHOOK_URL` and `ALERT_FAILED_JOB_THRESHOLD` (25).
- `docker compose -f docker-compose.prod.yml logs api` shows the logs.
