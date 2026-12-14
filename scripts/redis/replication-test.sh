#!/bin/sh
set -eu

key="poster:replication:check:$$"
value="replicated-$$"
: "${REDIS_ADMIN_USER:?Run make env first}"
: "${REDIS_ADMIN_PASSWORD:?Run make env first}"

redis_cli() {
  service=$1
  shift
  docker compose exec -T "$service" redis-cli --user "$REDIS_ADMIN_USER" \
    -a "$REDIS_ADMIN_PASSWORD" --no-auth-warning "$@"
}

cleanup() {
  docker compose up -d --wait redis redis-replica >/dev/null
  redis_cli redis DEL "$key" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

docker compose up -d --wait redis redis-replica
redis_cli redis INFO replication | grep -q '^role:master'
redis_cli redis-replica INFO replication | grep -q '^role:slave'
redis_cli redis SET "$key" "$value" >/dev/null
redis_cli redis --raw WAIT 1 10000 | grep -q '^1$'

i=0
while [ "$i" -lt 30 ]; do
  replicated=$(redis_cli redis-replica --raw GET "$key" 2>/dev/null || true)
  [ "$replicated" = "$value" ] && break
  i=$((i + 1))
  sleep 1
done
[ "$replicated" = "$value" ] || { echo "Данные не дошли до Redis replica" >&2; exit 1; }
echo "OK: master и replica доступны, роль и репликация подтверждены"

docker compose stop redis >/dev/null
replicated=$(redis_cli redis-replica --raw GET "$key")
[ "$replicated" = "$value" ] || { echo "Чтение с replica после остановки master не удалось" >&2; exit 1; }
echo "OK: данные читаются с replica после остановки master"

docker compose stop redis-replica >/dev/null
if redis_cli redis-replica PING >/dev/null 2>&1; then
  echo "Ошибка: Redis ответил после остановки обоих узлов" >&2
  exit 1
fi
echo "OK: при недоступности обоих узлов клиент получает ошибку соединения"
