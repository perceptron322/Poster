#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
compose=(docker compose -p poster-shard-lab -f scripts/mongo/sharding/compose.yaml)
cleanup() { "${compose[@]}" down -v >/dev/null; }
trap cleanup EXIT
"${compose[@]}" up -d config shard1 shard2
for spec in config:cfg shard1:s1 shard2:s2; do
  service=${spec%:*}
  rs=${spec#*:}
  ready=false
  for attempt in {1..60}; do
    if "${compose[@]}" exec -T "$service" mongosh --quiet --eval 'db.adminCommand({ping:1})' >/dev/null 2>&1; then ready=true; break; fi
    sleep 1
  done
  "$ready"
  "${compose[@]}" exec -T "$service" mongosh --quiet --eval "rs.initiate({_id:'$rs',members:[{_id:0,host:'$service:27017'}]})"
done
"${compose[@]}" up -d router
ready=false
for attempt in {1..60}; do
  if "${compose[@]}" exec -T router mongosh --quiet --eval 'db.adminCommand({ping:1})' >/dev/null 2>&1; then ready=true; break; fi
  sleep 1
done
"$ready"
"${compose[@]}" exec -T router mongosh --quiet --eval 'sh.addShard("s1/shard1:27017"); sh.addShard("s2/shard2:27017"); sh.stopBalancer();'
"${PYTHON:-python3}" scripts/mongo/sharding/bench.py
