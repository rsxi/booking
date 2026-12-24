#!/usr/bin/env bash
# Local demo: supervise PostgreSQL + the application in one container.
set -Eeuo pipefail
umask 077

APP_JAR="${APP_JAR:-/app/booking.jar}"
export SPRING_PROFILES_ACTIVE="${SPRING_PROFILES_ACTIVE:-prod}"
export SPRING_DOCKER_COMPOSE_ENABLED=false
export BOOKING_DEMO_AUTH_ENABLED="${BOOKING_DEMO_AUTH_ENABLED:-true}"
export MANAGEMENT_HEALTH_MAIL_ENABLED="${MANAGEMENT_HEALTH_MAIL_ENABLED:-false}"
export BOOKING_WEBHOOK_URL="${BOOKING_WEBHOOK_URL:-http://127.0.0.1:${SERVER_PORT:-8080}/api/booking/demo/webhook}"
export BOOKING_WEBHOOK_SECRET="${BOOKING_WEBHOOK_SECRET:-$(head -c 32 /dev/urandom | base64 | tr -d '\n')}"
APP_PID=
DB_STARTED=0

cleanup() {
  local status=$?
  trap - EXIT
  set +e
  if [[ -n "$APP_PID" ]] && kill -0 "$APP_PID" 2>/dev/null; then
    kill -TERM "$APP_PID"
    wait "$APP_PID"
  fi
  if [[ "$DB_STARTED" = 1 ]]; then
    pg_ctl -D "$PGDATA" -m fast -w stop
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

# Optional external DB: the same image can use a normal independently hosted
# PostgreSQL; the default docker run path uses only its internal database.
if [[ -n "${SPRING_DATASOURCE_URL:-}" ]]; then
  export JHIPSTER_SECURITY_AUTHENTICATION_JWT_BASE64_SECRET="${JHIPSTER_SECURITY_AUTHENTICATION_JWT_BASE64_SECRET:-$(head -c 64 /dev/urandom | base64 | tr -d '\n')}"
  exec java -jar "$APP_JAR" "$@"
fi

DATA_DIR="${BOOKING_DATA_DIR:-/var/lib/postgresql/data}"
export PGDATA="${PGDATA:-$DATA_DIR/pgdata}"
DB_PORT="${BOOKING_DB_PORT:-5432}"
mkdir -p "$DATA_DIR"
PASSWORD_FILE="$DATA_DIR/.booking-db-password"
JWT_FILE="$DATA_DIR/.booking-jwt-secret"

if [[ ! -s "$PASSWORD_FILE" ]]; then
  if [[ -s "$PGDATA/PG_VERSION" ]]; then
    echo "Missing password file for existing database; restore the original data volume." >&2
    exit 1
  fi
  head -c 32 /dev/urandom | base64 | tr -d '\n' > "$PASSWORD_FILE"
fi
if [[ ! -s "$JWT_FILE" ]]; then
  head -c 64 /dev/urandom | base64 | tr -d '\n' > "$JWT_FILE"
fi
chmod 600 "$PASSWORD_FILE" "$JWT_FILE"

if [[ ! -s "$PGDATA/PG_VERSION" ]]; then
  initdb -D "$PGDATA" --username=booking --pwfile="$PASSWORD_FILE" \
    --auth-local=trust --auth-host=scram-sha-256 --locale=C --encoding=UTF8
fi

# Only bind PostgreSQL to the container's loopback. No database port is published.
if ! pg_ctl -D "$PGDATA" -l "$DATA_DIR/postgresql.log" -o "-h 127.0.0.1 -p $DB_PORT -k ''" -w start; then
  tail -n 80 "$DATA_DIR/postgresql.log" >&2 || true
  exit 1
fi
DB_STARTED=1
export SPRING_DATASOURCE_URL="jdbc:postgresql://127.0.0.1:$DB_PORT/postgres"
export SPRING_DATASOURCE_USERNAME=booking
export SPRING_DATASOURCE_PASSWORD="$(cat "$PASSWORD_FILE")"
export JHIPSTER_SECURITY_AUTHENTICATION_JWT_BASE64_SECRET="${JHIPSTER_SECURITY_AUTHENTICATION_JWT_BASE64_SECRET:-$(cat "$JWT_FILE")}"

java -jar "$APP_JAR" "$@" &
APP_PID=$!
wait "$APP_PID"
