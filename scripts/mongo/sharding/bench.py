"""Isolated MongoDB shard-key benchmark; run via run.sh, never against app data."""
import json
import math
import random
import statistics
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pymongo
from pymongo import MongoClient
from pymongo.write_concern import WriteConcern

SEED = 20000
INSERTS = 10000
WORKERS = 16
BASE = datetime(2026, 1, 1, tzinfo=timezone.utc)
client = MongoClient("mongodb://127.0.0.1:27107", serverSelectionTimeoutMS=60000)
db = client.get_database("poster_shard_lab", write_concern=WriteConcern(w="majority", j=True))
assert client.admin.command("hello")["msg"] == "isdbgrid"
client.admin.command("enableSharding", db.name, primaryShard="s1")


def document(i):
    return {"_id": i, "schemaVersion": 2,
            "event": {"title": f"Event {i}", "type": "concert",
                      "status": "published", "starts_at": BASE + timedelta(minutes=i),
                      "ends_at": BASE + timedelta(minutes=i + 120)},
            "synced_at": BASE, "updated_at": BASE, "content": {"summary": "x" * 1024},
            "details": {"genre": "rock", "age_limit": 12},
            "performer_ids": [f"p{i % 1000}"], "program": [], "gallery": [],
            "rating": {"avg": None, "count": 0}}


def counts(col):
    return {r["shard"]: r["count"] for r in col.aggregate([{"$collStats": {"count": {}}}])}


def routing(col, query):
    plan = db.command("explain", {"find": col.name, "filter": query, "limit": 20},
                      verbosity="executionStats")
    names = set()

    def walk(obj):
        if isinstance(obj, dict):
            if "shardName" in obj:
                names.add(obj["shardName"])
            for v in obj.values():
                walk(v)
        elif isinstance(obj, list):
            for v in obj:
                walk(v)
    walk(plan)
    return sorted(names)


def measure(operation, values):
    def timed(value):
        start = time.perf_counter()
        operation(value)
        return (time.perf_counter() - start) * 1000
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        start = time.perf_counter()
        latencies = list(pool.map(timed, values))
        seconds = time.perf_counter() - start
    latencies.sort()
    return {"operations": len(values), "seconds": seconds,
            "ops_s": len(values) / seconds,
            "p50_ms": statistics.median(latencies),
            "p95_ms": latencies[math.ceil(len(latencies) * .95) - 1], "errors": 0}


results = {"mongodb": client.server_info()["version"], "pymongo": pymongo.version,
           "seed_documents": SEED, "insert_documents": INSERTS, "workers": WORKERS,
           "write_concern": {"w": "majority", "j": True},
           "date_utc": datetime.now(timezone.utc).isoformat(), "runs": []}
for repeat in range(1, 4):
    # Alternate order to reduce bias from warming the host.
    for candidate in (["ranged", "hashed"] if repeat % 2 else ["hashed", "ranged"]):
        col = db.event_pages
        col.drop()
        # Identical index sets: isolate routing rather than index maintenance cost.
        col.create_index([("_id", "hashed")])
        col.create_index([("event.type", 1), ("event.starts_at", 1)])
        col.create_index([("performer_ids", 1), ("event.starts_at", 1)])
        key = {"_id": 1 if candidate == "ranged" else "hashed"}
        args = {"numInitialChunks": 4} if candidate == "hashed" else {}
        client.admin.command("shardCollection", col.full_name, key=key, **args)
        if candidate == "ranged":
            client.admin.command("split", col.full_name, middle={"_id": SEED // 2 + 1})
            client.admin.command("moveChunk", col.full_name, find={"_id": 0}, to="s2",
                                 _waitForDelete=True)
        for offset in range(1, SEED + 1, 1000):
            col.insert_many([document(i) for i in range(offset, offset + 1000)])
        before = counts(col)
        # Read warmup and connection-pool warmup are outside measurements.
        measure(lambda i: col.find_one({"_id": i}), list(range(1, 1001)))
        rng = random.Random(42)
        points = [rng.randrange(1, SEED + 1) for _ in range(4000)]
        ranges = [rng.randrange(1, SEED - 100) for _ in range(2000)]
        point = lambda i: col.find_one({"_id": i})
        scan = lambda i: list(col.find({"_id": {"$gte": i, "$lt": i + 100}}).sort("_id", 1).limit(20))
        measure(scan, ranges[:200])
        metrics = {"point_read": measure(point, points), "range_read": measure(scan, ranges)}
        # Generate outside timing; ascending submissions, 16 concurrent inserts.
        documents = [document(i) for i in range(SEED + 1, SEED + INSERTS + 1)]
        metrics["insert"] = measure(col.insert_one, documents)
        after = counts(col)
        assert sum(before.values()) == SEED
        assert sum(after.values()) == SEED + INSERTS
        run = {"repeat": repeat, "candidate": candidate, "key": key,
               "before": before, "after": after,
               "insert_by_shard": {s: after[s] - before[s] for s in after},
               "routing": {"point": routing(col, {"_id": 100}),
                           "range": routing(col, {"_id": {"$gte": 100, "$lt": 200}}),
                           "catalog": routing(col, {"event.type": "concert"})},
               "metrics": metrics}
        results["runs"].append(run)
        print(json.dumps(run), flush=True)
Path("docs/performance/mongo_sharding.json").write_text(json.dumps(results, indent=2) + "\n")
