#!/bin/sh
set -eu

: "${REDIS_ADMIN_USER:?Run make env first}"
: "${REDIS_ADMIN_PASSWORD:?Run make env first}"
: "${REDIS_SENTINEL_CLIENT_USER:?Run make env first}"
: "${REDIS_SENTINEL_CLIENT_PASSWORD:?Run make env first}"
: "${SERVER_PORT:=8081}"

key="poster:replication:check:$$"
value="replicated-$$"
api="http://127.0.0.1:${SERVER_PORT}"
services="redis redis-replica redis-sentinel-1 redis-sentinel-2 redis-sentinel-3"
check_api=${SKIP_API:-0}

redis_cli() {
  service=$1
  shift
  docker compose exec -T "$service" redis-cli --user "$REDIS_ADMIN_USER" \
    -a "$REDIS_ADMIN_PASSWORD" --no-auth-warning --raw "$@"
}

sentinel_cli() {
  docker compose exec -T redis-sentinel-1 redis-cli \
    --user "$REDIS_SENTINEL_CLIENT_USER" -a "$REDIS_SENTINEL_CLIENT_PASSWORD" \
    --no-auth-warning --raw "$@"
}

cleanup() {
  docker compose unpause redis redis-replica >/dev/null 2>&1 || true
  docker compose up -d $services >/dev/null
}
trap cleanup EXIT INT TERM

docker compose up -d --wait $services
if [ "$check_api" != 1 ]; then
  docker compose up -d --wait db mongo
  docker compose up -d --build api
  i=0
  until curl -fsS "$api/readyz" >/dev/null; do
    i=$((i + 1))
    [ "$i" -lt 60 ] || { echo "API не стала готова" >&2; exit 1; }
    sleep 1
  done
fi

if redis_cli redis INFO replication | grep -q '^role:master'; then
  master_service=redis
  replica_service=redis-replica
else
  master_service=redis-replica
  replica_service=redis
fi
redis_cli "$master_service" INFO replication | grep -q '^role:master'
redis_cli "$replica_service" INFO replication | grep -q '^role:slave'
sentinel_count=$(sentinel_cli -p 26379 SENTINEL sentinels poster-master | grep -c '^name$')
[ "$sentinel_count" -eq 2 ] || { echo "Sentinel quorum не сформирован (обнаружено соседей: $sentinel_count)" >&2; exit 1; }

redis_cli "$master_service" SET "$key" "$value" EX 60 >/dev/null
redis_cli "$master_service" WAIT 1 10000 | grep -q '^1$'
redis_cli "$replica_service" GET "$key" | grep -q "^${value}$"
echo "OK: три Sentinel видят master и replica, запись реплицирована"

# Keep the endpoint address available while simulating an unresponsive master.
docker compose pause "$master_service" >/dev/null

i=0
until redis_cli "$replica_service" INFO replication | grep -q '^role:master'; do
  i=$((i + 1))
  [ "$i" -lt 60 ] || { echo "Sentinel не повысил replica до master" >&2; exit 1; }
  sleep 1
done

master_addr=$(sentinel_cli -p 26379 SENTINEL get-master-addr-by-name poster-master)
expected_master=$replica_service
printf '%s\n' "$master_addr" | grep -q "^${expected_master}$"
[ "$(printf '%s\n' "$master_addr" | tail -n 1)" = "6379" ]
redis_cli "$replica_service" GET "$key" | grep -q "^${value}$"
if [ "$check_api" != 1 ]; then
  curl -fsS "$api/readyz" >/dev/null
  curl -fsS "$api/api/v1/events/popular" >/dev/null
  echo "OK: replica автоматически повышена, Sentinel и API работают через новый master"
else
  echo "OK: replica автоматически повышена, Sentinel публикует новый master"
fi

# Старый master возвращается как replica к новому master.
docker compose unpause "$master_service"
i=0
until redis_cli "$master_service" INFO replication | grep -q '^role:slave' && \
      redis_cli "$master_service" INFO replication | grep -q 'master_link_status:up'; do
  i=$((i + 1))
  [ "$i" -lt 60 ] || { echo "Старый master не присоединился как replica" >&2; exit 1; }
  sleep 1
done
echo "OK: старый master вернулся в кластер как replica"
