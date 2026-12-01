#!/usr/bin/env bash
# Shared lifecycle for disposable sharding labs. Source after declaring compose.

mongo_eval() {
  "${compose[@]}" exec -T "$1" mongosh --quiet --eval '
    globalThis.assert = require("assert");
    assert.eq = assert.deepStrictEqual;
    assert.commandWorked = result => assert.eq(result.ok, 1, JSON.stringify(result));
  '"$2"
}

wait_mongo() {
  local service=$1 expression=$2 attempt
  for ((attempt=0; attempt<90; attempt++)); do
    if mongo_eval "$service" "$expression" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  echo "Timeout waiting for $service: $expression" >&2
  return 1
}

start_cluster() {
  "${compose[@]}" up -d config shard1 shard1b shard1c shard2 shard2b shard2c
  local service
  for service in config shard1 shard1b shard1c shard2 shard2b shard2c; do
    wait_mongo "$service" 'assert.commandWorked(db.adminCommand({ping:1}))'
  done
  mongo_eval config "assert.commandWorked(rs.initiate({_id:'cfg',configsvr:true,members:[{_id:0,host:'config:27017'}]}))"
  for service in shard1 shard2; do
    local rs="s${service#shard}"
    mongo_eval "$service" "assert.commandWorked(rs.initiate({_id:'$rs',members:[
      {_id:0,host:'$service:27017'},
      {_id:1,host:'${service}b:27017'},
      {_id:2,host:'${service}c:27017'}]}))"
    wait_mongo "$service" 'const s=rs.status(); assert.eq(s.members.filter(m=>m.stateStr==="PRIMARY").length,1); assert.eq(s.members.filter(m=>m.stateStr==="SECONDARY").length,2)'
  done
  wait_mongo config 'assert.eq(db.hello().isWritablePrimary,true)'
  "${compose[@]}" up -d router
  wait_mongo router 'assert.eq(db.hello().msg,"isdbgrid")'
  mongo_eval router 'assert.commandWorked(sh.addShard("s1/shard1:27017,shard1b:27017,shard1c:27017")); assert.commandWorked(sh.addShard("s2/shard2:27017,shard2b:27017,shard2c:27017")); sh.stopBalancer();'
}

cleanup_cluster() {
  local result=$?
  trap - EXIT
  if ((result != 0)); then "${compose[@]}" logs --tail=30 >&2 || true; fi
  "${compose[@]}" down -v --remove-orphans >/dev/null || result=1
  exit "$result"
}
