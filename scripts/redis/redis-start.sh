#!/bin/sh
set -eu

: "${REDIS_USER:?REDIS_USER is required}"
: "${REDIS_PASSWORD:?REDIS_PASSWORD is required}"
: "${REDIS_ADMIN_USER:?REDIS_ADMIN_USER is required}"
: "${REDIS_ADMIN_PASSWORD:?REDIS_ADMIN_PASSWORD is required}"
: "${REDIS_REPLICATION_USER:?REDIS_REPLICATION_USER is required}"
: "${REDIS_REPLICATION_PASSWORD:?REDIS_REPLICATION_PASSWORD is required}"
: "${REDIS_SENTINEL_USER:?REDIS_SENTINEL_USER is required}"
: "${REDIS_SENTINEL_PASSWORD:?REDIS_SENTINEL_PASSWORD is required}"
: "${REDIS_SENTINEL_CLIENT_USER:?REDIS_SENTINEL_CLIENT_USER is required}"
: "${REDIS_SENTINEL_CLIENT_PASSWORD:?REDIS_SENTINEL_CLIENT_PASSWORD is required}"
: "${REDIS_NODE_NAME:=$(if [ "${1:-master}" = "replica" ]; then printf redis-replica; else printf redis; fi)}"

acl_file=/tmp/redis-users.acl
runtime_config=/data/redis.conf
{
  printf 'user default off\n'
  printf 'user %s on >%s ~poster:* ~booking:* +@read +@write +@transaction +@scripting +@connection -@dangerous +info\n' \
    "$REDIS_USER" "$REDIS_PASSWORD"
  printf 'user %s on >%s ~* +@all\n' "$REDIS_ADMIN_USER" "$REDIS_ADMIN_PASSWORD"
  printf 'user %s on >%s ~* +@connection +psync +replconf +sync +ping\n' \
    "$REDIS_REPLICATION_USER" "$REDIS_REPLICATION_PASSWORD"
  printf 'user %s on >%s resetchannels &__sentinel__:hello +multi +slaveof +replicaof +ping +exec +subscribe +config|rewrite +role +publish +info +client|setname +client|kill +script|kill\n' \
    "$REDIS_SENTINEL_USER" "$REDIS_SENTINEL_PASSWORD"
} > "$acl_file"
chown redis:redis "$acl_file"
chmod 600 "$acl_file"

# Redis rewrites its config when Sentinel reconfigures a node. Keep the
# checked-in baseline read-only, but give each persistent node a writable copy.
if [ ! -f "$runtime_config" ]; then
  cp /usr/local/etc/redis/redis.conf "$runtime_config"
fi
# Every Redis node may be demoted to replica by Sentinel. Persist the
# replication credentials on all nodes so the former master can authenticate
# to the newly promoted one after it rejoins.
sed -i '/^masteruser /d; /^masterauth /d' "$runtime_config"
printf 'masteruser "%s"\nmasterauth "%s"\n' \
  "$REDIS_REPLICATION_USER" "$REDIS_REPLICATION_PASSWORD" >> "$runtime_config"
chown redis:redis "$runtime_config"
chmod 600 "$runtime_config"

master_addr=$(redis-cli --user "$REDIS_SENTINEL_CLIENT_USER" \
  -a "$REDIS_SENTINEL_CLIENT_PASSWORD" --no-auth-warning --raw \
  -h redis-sentinel-1 -p 26379 SENTINEL get-master-addr-by-name \
  "${REDIS_MASTER_NAME:-poster-master}" 2>/dev/null || true)
master_host=$(printf '%s\n' "$master_addr" | sed -n '1p')
master_port=$(printf '%s\n' "$master_addr" | sed -n '2p')
case "$master_port" in
  ''|*[!0-9]*) master_host=; master_port= ;;
esac

if [ -n "$master_host" ]; then
  if [ "$master_host" = "$REDIS_NODE_NAME" ]; then
    # This node is the elected master; discard a stale replicaof saved by
    # CONFIG REWRITE before Redis reads the writable runtime config.
    sed -i '/^replicaof /d' "$runtime_config"
    set -- --masteruser "$REDIS_REPLICATION_USER" --masterauth "$REDIS_REPLICATION_PASSWORD" \
      --replica-announce-ip "$REDIS_NODE_NAME" --replica-announce-port 6379
  else
    set -- --replicaof "$master_host" "$master_port" --replica-read-only yes \
      --masteruser "$REDIS_REPLICATION_USER" --masterauth "$REDIS_REPLICATION_PASSWORD" \
      --replica-announce-ip "$REDIS_NODE_NAME" --replica-announce-port 6379
  fi
elif [ "${1:-master}" = "replica" ] && ! grep -q '^replicaof ' "$runtime_config"; then
  # Initial Compose boot starts the replica before Sentinel is available.
  set -- --replicaof redis 6379 --replica-read-only yes \
    --masteruser "$REDIS_REPLICATION_USER" --masterauth "$REDIS_REPLICATION_PASSWORD" \
    --replica-announce-ip "$REDIS_NODE_NAME" --replica-announce-port 6379
else
  set -- --masteruser "$REDIS_REPLICATION_USER" --masterauth "$REDIS_REPLICATION_PASSWORD"
fi

exec docker-entrypoint.sh redis-server "$runtime_config" --aclfile "$acl_file" "$@"
