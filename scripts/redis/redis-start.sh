#!/bin/sh
set -eu

: "${REDIS_USER:?REDIS_USER is required}"
: "${REDIS_PASSWORD:?REDIS_PASSWORD is required}"
: "${REDIS_ADMIN_USER:?REDIS_ADMIN_USER is required}"
: "${REDIS_ADMIN_PASSWORD:?REDIS_ADMIN_PASSWORD is required}"
: "${REDIS_REPLICATION_USER:?REDIS_REPLICATION_USER is required}"
: "${REDIS_REPLICATION_PASSWORD:?REDIS_REPLICATION_PASSWORD is required}"

acl_file=/tmp/redis-users.acl
{
  printf 'user default off\n'
  printf 'user %s on >%s ~poster:* ~booking:* +@read +@write +@transaction +@scripting +@connection -@dangerous +info\n' \
    "$REDIS_USER" "$REDIS_PASSWORD"
  printf 'user %s on >%s ~* +@all\n' "$REDIS_ADMIN_USER" "$REDIS_ADMIN_PASSWORD"
  printf 'user %s on >%s ~* +@connection +psync +replconf +sync\n' \
    "$REDIS_REPLICATION_USER" "$REDIS_REPLICATION_PASSWORD"
} > "$acl_file"
chown redis:redis "$acl_file"
chmod 600 "$acl_file"

if [ "${1:-master}" = "replica" ]; then
  set -- --replicaof redis 6379 --replica-read-only yes \
    --masteruser "$REDIS_REPLICATION_USER" --masterauth "$REDIS_REPLICATION_PASSWORD"
else
  set --
fi

exec docker-entrypoint.sh redis-server /usr/local/etc/redis/redis.conf --aclfile "$acl_file" "$@"
