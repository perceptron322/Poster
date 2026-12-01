#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
# Unique project and random host port: never stop an existing lab or app instance.
export SHARD_ROUTER_PORT=0
compose=(docker compose -p "poster-shard-failover-$$" -f scripts/mongo/sharding/compose.yaml)
source scripts/mongo/sharding/cluster.sh
trap cleanup_cluster EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
start_cluster

mongo_eval router '
assert.commandWorked(db.adminCommand({enableSharding:"poster_failover_lab",primaryShard:"s1"}));
assert.commandWorked(sh.shardCollection("poster_failover_lab.checks",{_id:1}));
assert.commandWorked(sh.splitAt("poster_failover_lab.checks",{_id:0}));
assert.commandWorked(sh.moveChunk("poster_failover_lab.checks",{_id:-1},"s2"));
const c=db.getSiblingDB("poster_failover_lab").checks;
assert.eq(c.insertMany([{_id:-1,value:0},{_id:1,value:0}],{writeConcern:{w:"majority",j:true,wtimeout:10000}}).acknowledged,true);
'

for seed in shard1 shard2; do
  primary=$(mongo_eval "$seed" 'print(db.hello().primary)')
  primary=${primary%:27017}
  observer=$seed
  [[ "$observer" != "$primary" ]] || observer="${seed}b"
  echo "FAILOVER ${seed}: killing PRIMARY $primary (SIGKILL)"
  started=$SECONDS
  "${compose[@]}" kill -s SIGKILL "$primary"
  wait_mongo "$observer" "const s=rs.status(); assert(s.members.some(m=>m.stateStr==='PRIMARY' && m.name!=='$primary:27017'))"
  replacement=$(mongo_eval "$observer" 'print(db.hello().primary)')
  echo "FAILOVER ${seed}: new PRIMARY $replacement after $((SECONDS-started)) s"
  # Both ranges must remain readable and writable through the same mongos.
  mongo_eval router '
const c=db.getSiblingDB("poster_failover_lab").checks;
for (const id of [-1,1]) {
  const before=c.findOne({_id:id}); assert(before);
  const r=c.updateOne({_id:id},{$inc:{value:1}},{writeConcern:{w:"majority",j:true,wtimeout:10000}});
  assert.eq(r.matchedCount,1);
  assert.eq(c.findOne({_id:id}).value,before.value+1);
}
assert.eq(c.countDocuments({}),2);
print("PASS: both shards read/write via mongos, majority acknowledged");
'
  "${compose[@]}" start "$primary"
  wait_mongo "$observer" 'const s=rs.status(); assert.eq(s.members.filter(m=>m.health===1 && [1,2].includes(m.state)).length,3)'
  # Read directly on the recovered member to prove it caught up with writes.
  expected=1
  [[ "$seed" != shard2 ]] || expected=2
  id=1
  [[ "$seed" != shard2 ]] || id=-1
  wait_mongo "$primary" "db.getMongo().setReadPref('secondaryPreferred'); const d=db.getSiblingDB('poster_failover_lab').checks.findOne({_id:$id}); assert(d); assert.eq(d.value,$expected)"
  echo "PASS: $primary recovered and contains writes made during outage"
done
mongo_eval router 'const c=db.getSiblingDB("poster_failover_lab").checks; assert.eq(c.countDocuments({value:2}),2); print("PASS: all original documents preserved, both failovers verified")'

echo 'FULL SHARD OUTAGE: killing all three members of s2'
"${compose[@]}" kill -s SIGKILL shard2 shard2b shard2c
mongo_eval router '
const c=db.getSiblingDB("poster_failover_lab").checks;
assert.eq(c.find({_id:1}).maxTimeMS(10000).toArray()[0].value,2);
assert.eq(c.updateOne({_id:1},{$inc:{value:1}},{writeConcern:{w:"majority",j:true,wtimeout:10000}}).matchedCount,1);
let unavailable=false;
try { c.find({_id:-1}).maxTimeMS(3000).toArray(); }
catch (e) {
  assert([50,133].includes(e.code),"Unexpected error: "+e);
  unavailable=true;
  print("Expected unavailable shard error: "+e.code+" "+e.codeName);
}
assert(unavailable,"Reading the stopped shard must fail");
print("PASS: s1 remains readable/writable; s2 is unavailable");
'
"${compose[@]}" start shard2 shard2b shard2c
wait_mongo shard2 'const s=rs.status(); assert.eq(s.members.filter(m=>m.stateStr==="PRIMARY").length,1); assert.eq(s.members.filter(m=>m.stateStr==="SECONDARY").length,2)'
wait_mongo router 'const c=db.getSiblingDB("poster_failover_lab").checks; assert.eq(c.findOne({_id:-1}).value,2); assert.eq(c.findOne({_id:1}).value,3); assert.eq(c.countDocuments({}),2)'
echo 'PASS: full shard restored, all documents and acknowledged writes preserved'
