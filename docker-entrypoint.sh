#!/usr/bin/env bash
set -Eeuo pipefail

if [[ "${RUN_FINANCE_CRON:-false}" == "true" ]]; then
  exec node /app/scripts/finance-cron-trigger.mjs
fi
if [[ "${RUN_OPTICAL_WORKFLOW_CRON:-false}" == "true" ]]; then
  exec node /app/scripts/optical-workflow-cron-trigger.mjs
fi

POSTGRES_DB="${POSTGRES_DB:-loqman_optique}"
POSTGRES_USER="${POSTGRES_USER:-loqman_app}"
POSTGRES_PORT="${POSTGRES_PORT:-5432}"
PGDATA="${PGDATA:-/var/lib/postgresql/data}"
PRODUCT_IMAGE_STORAGE_DIR="${PRODUCT_IMAGE_STORAGE_DIR:-/app/data/product-images}"
FINANCE_DOCUMENT_STORAGE_DIR="${FINANCE_DOCUMENT_STORAGE_DIR:-/app/data/finance-documents}"
OPTICAL_WORKFLOW_DOCUMENT_STORAGE_DIR="${OPTICAL_WORKFLOW_DOCUMENT_STORAGE_DIR:-/app/data/optical-workflow-documents}"
PORT="${PORT:-3000}"

for identifier in "$POSTGRES_DB" "$POSTGRES_USER"; do
  if [[ ! "$identifier" =~ ^[A-Za-z_][A-Za-z0-9_]{0,62}$ ]]; then
    echo "POSTGRES_DB and POSTGRES_USER must be valid PostgreSQL identifiers." >&2
    exit 1
  fi
done

if [[ "$POSTGRES_USER" == "postgres" ]]; then
  echo "POSTGRES_USER must be an application role, not the PostgreSQL superuser." >&2
  exit 1
fi

if [[ ! "$POSTGRES_PORT" =~ ^[0-9]+$ || ! "$PORT" =~ ^[0-9]+$ ]]; then
  echo "POSTGRES_PORT and PORT must be numeric." >&2
  exit 1
fi

POSTGRES_BIN="$(find /usr/lib/postgresql -type f -name initdb -print -quit)"
if [[ -z "$POSTGRES_BIN" ]]; then
  echo "PostgreSQL server binaries were not found." >&2
  exit 1
fi
POSTGRES_BIN="${POSTGRES_BIN%/initdb}"

mkdir -p "$PGDATA" "$PRODUCT_IMAGE_STORAGE_DIR" "$FINANCE_DOCUMENT_STORAGE_DIR" "$OPTICAL_WORKFLOW_DOCUMENT_STORAGE_DIR"
chown postgres:postgres "$PGDATA"
chmod 700 "$PGDATA"
chown node:node "$PRODUCT_IMAGE_STORAGE_DIR"
chown node:node "$FINANCE_DOCUMENT_STORAGE_DIR"
chown node:node "$OPTICAL_WORKFLOW_DOCUMENT_STORAGE_DIR"
install -d -o postgres -g postgres -m 2775 /var/run/postgresql

initialize_database=false
if [[ ! -s "$PGDATA/PG_VERSION" ]]; then
  if [[ -n "$(find "$PGDATA" -mindepth 1 -maxdepth 1 -print -quit)" ]]; then
    echo "PGDATA is not empty but has no initialized PostgreSQL cluster; refusing to overwrite it." >&2
    exit 1
  fi
  initialize_database=true
fi

PASSWORD_FILE="$PGDATA/.app-db-password"
if [[ -s "$PASSWORD_FILE" ]]; then
  persisted_password="$(<"$PASSWORD_FILE")"
  if [[ -n "${POSTGRES_PASSWORD:-}" && "$POSTGRES_PASSWORD" != "$persisted_password" ]]; then
    echo "POSTGRES_PASSWORD does not match the credential saved with this database. Restore the original Render secret or persistent disk." >&2
    exit 1
  fi
  POSTGRES_PASSWORD="$persisted_password"
elif [[ -z "${POSTGRES_PASSWORD:-}" ]]; then
  if [[ "$initialize_database" != true ]]; then
    echo "POSTGRES_PASSWORD is unset and no saved credential was found in PGDATA; refusing to guess the password for the existing database." >&2
    exit 1
  fi
  POSTGRES_PASSWORD="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(48).toString("base64url"))')"
  echo "POSTGRES_PASSWORD was not configured; generated a random database credential and saved it on the persistent disk."
fi

if [[ "$initialize_database" == true ]]; then
  runuser -u postgres -- "$POSTGRES_BIN/initdb" \
    --pgdata="$PGDATA" \
    --username=postgres \
    --auth-local=peer \
    --auth-host=scram-sha-256
fi

if [[ ! -s "$PASSWORD_FILE" ]]; then
  (umask 077; printf '%s\n' "$POSTGRES_PASSWORD" > "$PASSWORD_FILE")
  chown postgres:postgres "$PASSWORD_FILE"
  chmod 600 "$PASSWORD_FILE"
fi

runuser -u postgres -- "$POSTGRES_BIN/pg_ctl" \
  --pgdata="$PGDATA" \
  --log="$PGDATA/postgres.log" \
  --options="-h 127.0.0.1 -p $POSTGRES_PORT -c listen_addresses=127.0.0.1 -c unix_socket_directories=/var/run/postgresql" \
  --wait start

if [[ "$initialize_database" == true ]]; then
  runuser -u postgres -- "$POSTGRES_BIN/psql" \
    --no-psqlrc \
    --set=ON_ERROR_STOP=1 \
    --set=app_user="$POSTGRES_USER" \
    --set=app_password="$POSTGRES_PASSWORD" \
    --set=app_db="$POSTGRES_DB" \
    --dbname=postgres <<'SQL'
CREATE ROLE :"app_user" LOGIN PASSWORD :'app_password';
CREATE DATABASE :"app_db" OWNER :"app_user";
SQL
fi

DATABASE_URL="$(
  POSTGRES_USER="$POSTGRES_USER" \
  POSTGRES_PASSWORD="$POSTGRES_PASSWORD" \
  POSTGRES_DB="$POSTGRES_DB" \
  POSTGRES_PORT="$POSTGRES_PORT" \
  node -e 'const e = encodeURIComponent; console.log(`postgresql://${e(process.env.POSTGRES_USER)}:${e(process.env.POSTGRES_PASSWORD)}@127.0.0.1:${process.env.POSTGRES_PORT}/${e(process.env.POSTGRES_DB)}?schema=public`);'
)"
export DATABASE_URL

failed_migration="$(
  PGPASSWORD="$POSTGRES_PASSWORD" "$POSTGRES_BIN/psql" \
    --no-psqlrc \
    --host=127.0.0.1 \
    --username="$POSTGRES_USER" \
    --dbname="$POSTGRES_DB" \
    --tuples-only \
    --no-align \
    --command='SELECT COUNT(*) FROM "_prisma_migrations" WHERE "migration_name" = '\''20261230120000_lab_timer_and_skip_price_approval'\'' AND "finished_at" IS NULL AND "rolled_back_at" IS NULL;' \
    2>/dev/null || true
)"
if [[ "$failed_migration" =~ [1-9][0-9]* ]]; then
  echo "Resolving the previously failed laboratory-timer migration before retrying deployment." >&2
  npx prisma migrate resolve --rolled-back 20261230120000_lab_timer_and_skip_price_approval
fi

npm run db:deploy

bootstrap_admin_configured=false
if [[ -n "${BOOTSTRAP_ADMIN_EMAIL:-}${BOOTSTRAP_ADMIN_NAME:-}${BOOTSTRAP_ADMIN_PASSWORD:-}" ]]; then
  if [[ -z "${BOOTSTRAP_ADMIN_EMAIL:-}" || -z "${BOOTSTRAP_ADMIN_NAME:-}" || -z "${BOOTSTRAP_ADMIN_PASSWORD:-}" ]]; then
    echo "Set BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_NAME, and BOOTSTRAP_ADMIN_PASSWORD together." >&2
    exit 1
  fi
  bootstrap_admin_configured=true
fi

user_count="$(
  PGPASSWORD="$POSTGRES_PASSWORD" "$POSTGRES_BIN/psql" \
    --no-psqlrc \
    --host=127.0.0.1 \
    --username="$POSTGRES_USER" \
    --dbname="$POSTGRES_DB" \
    --tuples-only \
    --no-align \
    --command='SELECT COUNT(*) FROM "User";'
)"
if [[ "$user_count" == "0" ]]; then
  if [[ "$bootstrap_admin_configured" != true ]]; then
    echo "No administrator exists. Set BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_NAME, and BOOTSTRAP_ADMIN_PASSWORD." >&2
    exit 1
  fi
  runuser -u node -- env \
    DATABASE_URL="$DATABASE_URL" \
    BOOTSTRAP_ADMIN_EMAIL="$BOOTSTRAP_ADMIN_EMAIL" \
    BOOTSTRAP_ADMIN_NAME="$BOOTSTRAP_ADMIN_NAME" \
    BOOTSTRAP_ADMIN_PASSWORD="$BOOTSTRAP_ADMIN_PASSWORD" \
    npm run db:bootstrap-admin
fi

server_pid=""
cleanup() {
  status=$?
  trap - EXIT INT TERM
  if [[ -n "$server_pid" ]] && kill -0 "$server_pid" 2>/dev/null; then
    kill -TERM "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
  fi
  runuser -u postgres -- "$POSTGRES_BIN/pg_ctl" --pgdata="$PGDATA" --mode=fast --wait stop >/dev/null 2>&1 || true
  exit "$status"
}
trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

runuser -u node -- npm start -- --hostname 0.0.0.0 --port "$PORT" &
server_pid=$!
wait "$server_pid"
