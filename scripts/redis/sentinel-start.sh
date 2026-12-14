#!/bin/sh
set -eu

: "${REDIS_SENTINEL_USER:?REDIS_SENTINEL_USER is required}"
: "${REDIS_SENTINEL_PASSWORD:?REDIS_SENTINEL_PASSWORD is required}"
: "${REDIS_SENTINEL_CLIENT_USER:?REDIS_SENTINEL_CLIENT_USER is required}"
: "${REDIS_SENTINEL_CLIENT_PASSWORD:?REDIS_SENTINEL_CLIENT_PASSWORD is required}"
: "${REDIS_SENTINEL_PEER_USER:?REDIS_SENTINEL_PEER_USER is required}"
: "${REDIS_SENTINEL_PEER_PASSWORD:?REDIS_SENTINEL_PEER_PASSWORD is required}"
: "${REDIS_ADMIN_USER:?REDIS_ADMIN_USER is required}"
: "${REDIS_ADMIN_PASSWORD:?REDIS_ADMIN_PASSWORD is required}"

acl_file=/data/sentinel-users.acl
{
  printf 'user default off\n'
  printf 'user %s on >%s resetchannels &* -@all +auth +client|getname +client|id +client|setname +client|setinfo +command +hello +ping +sentinel|get-master-addr-by-name +sentinel|master +sentinel|myid +sentinel|replicas +sentinel|sentinels\n' \
    "$REDIS_SENTINEL_CLIENT_USER" "$REDIS_SENTINEL_CLIENT_PASSWORD"
  printf 'user %s on >%s ~* &* +@all\n' \
    "$REDIS_SENTINEL_PEER_USER" "$REDIS_SENTINEL_PEER_PASSWORD"
  printf 'user %s on >%s ~* &* +@all\n' \
    "$REDIS_ADMIN_USER" "$REDIS_ADMIN_PASSWORD"
} > "$acl_file"
chmod 600 "$acl_file"

config=/data/sentinel.conf
if [ ! -f "$config" ]; then
  cat > "$config" <<EOF
port 26379
bind 0.0.0.0
protected-mode yes
dir /data
sentinel resolve-hostnames yes
sentinel announce-hostnames yes
sentinel monitor poster-master redis 6379 2
sentinel down-after-milliseconds poster-master 5000
sentinel failover-timeout poster-master 30000
sentinel parallel-syncs poster-master 1
sentinel auth-user poster-master $REDIS_SENTINEL_USER
sentinel auth-pass poster-master $REDIS_SENTINEL_PASSWORD
sentinel sentinel-user $REDIS_SENTINEL_PEER_USER
sentinel sentinel-pass $REDIS_SENTINEL_PEER_PASSWORD
EOF
  chmod 600 "$config"
fi

exec docker-entrypoint.sh redis-server "$config" --sentinel --aclfile "$acl_file"
