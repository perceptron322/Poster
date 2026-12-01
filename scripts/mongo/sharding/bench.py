
"""Isolated MongoDB shard-key benchmark; run via run.sh, never against app data."""

import json
import math
import os
import random
import statistics
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pymongo
from bson import json_util
from pymongo import MongoClient
from pymongo.write_concern import WriteConcern


SEED = 20000
INSERTS = 10000
WORKERS = 16

BASE = datetime(2026, 1, 1, tzinfo=timezone.utc)

client = MongoClient(
    f"mongodb://127.0.0.1:{os.environ.get('SHARD_ROUTER_PORT', '27107')}",
    serverSelectionTimeoutMS=60000,
)

db = client.get_database(
    "poster_shard_lab",
    write_concern=WriteConcern(w="majority", j=True),
)

assert client.admin.command("hello")["msg"] == "isdbgrid"

client.admin.command(
    "enableSharding",
    db.name,
    primaryShard="s1",
)


def document(i):
    """Generate a synthetic event document."""

    return {
        "_id": i,
        "schemaVersion": 2,
        "event": {
            "title": f"Event {i}",
            "type": "concert",
            "status": "published",
            "starts_at": BASE + timedelta(minutes=i),
            "ends_at": BASE + timedelta(minutes=i + 120),
        },
        "synced_at": BASE,
        "updated_at": BASE,
        "content": {
            "summary": "x" * 1024,
        },
        "details": {
            "genre": "rock",
            "age_limit": 12,
        },
        "performer_ids": [f"p{i % 1000}"],
        "program": [],
        "gallery": [],
        "rating": {
            "avg": None,
            "count": 0,
        },
    }


def shard_distribution(col):
    """Return per-shard document and storage statistics."""

    pipeline = [
        {
            "$collStats": {
                "count": {},
                "storageStats": {},
            }
        }
    ]

    result = {}

    for row in col.aggregate(pipeline):
        shard = row["shard"]
        storage = row.get("storageStats", {})

        result[shard] = {
            "documents": row.get("count", 0),
            "storage_bytes": storage.get("storageSize", 0),
            "index_bytes": storage.get("totalIndexSize", 0),
        }

    return result


def explain_query(col, query):
    """Return router-level execution statistics and involved shards."""

    plan = db.command(
        "explain",
        {
            "find": col.name,
            "filter": query,
        },
        verbosity="executionStats",
    )

    names = set()
    per_shard = {}

    def walk(obj):
        if isinstance(obj, dict):
            shard_name = obj.get("shardName")

            if shard_name:
                names.add(shard_name)

            shards = obj.get("shards")

            if isinstance(shards, dict):
                for name, details in shards.items():
                    names.add(name)

                    if isinstance(details, dict):
                        stats = details.get("executionStats")

                        if isinstance(stats, dict):
                            per_shard[name] = stats

            elif isinstance(shards, list):
                for details in shards:
                    if isinstance(details, dict):
                        name = details.get("shardName")

                        if name:
                            names.add(name)

                            stats = details.get("executionStats")

                            if isinstance(stats, dict):
                                per_shard[name] = stats

            for value in obj.values():
                walk(value)

        elif isinstance(obj, list):
            for value in obj:
                walk(value)

    walk(plan)

    stats = plan.get("executionStats", {})

    if stats:
        total_docs = stats.get("totalDocsExamined")
        total_keys = stats.get("totalKeysExamined")
        returned = stats.get("nReturned")
        elapsed = stats.get("executionTimeMillis")

    else:
        total_docs = sum(
            v.get("totalDocsExamined", 0)
            for v in per_shard.values()
        )

        total_keys = sum(
            v.get("totalKeysExamined", 0)
            for v in per_shard.values()
        )

        returned = sum(
            v.get("nReturned", 0)
            for v in per_shard.values()
        )

        elapsed = None

    return {
        "shards": sorted(names),
        "nReturned": returned,
        "totalDocsExamined": total_docs,
        "totalKeysExamined": total_keys,
        "executionTimeMillis": elapsed,
    }


def chunk_distribution(col):
    """Read chunk ranges from MongoDB 7.0 config metadata."""

    config = client["config"]

    collection = config["collections"].find_one(
        {"_id": col.full_name}
    )

    if not collection:
        return {
            "error": f"No config.collections entry for {col.full_name}"
        }

    chunks = list(
        config["chunks"]
        .find({"uuid": collection["uuid"]})
        .sort("min", 1)
    )

    by_shard = {}
    ranges = []

    for chunk in chunks:
        shard = chunk["shard"]

        by_shard[shard] = by_shard.get(shard, 0) + 1

        ranges.append(
            {
                "shard": shard,
                "min": json_util.dumps(
                    chunk["min"],
                    json_options=json_util.CANONICAL_JSON_OPTIONS,
                ),
                "max": json_util.dumps(
                    chunk["max"],
                    json_options=json_util.CANONICAL_JSON_OPTIONS,
                ),
            }
        )

    return {
        "total_chunks": len(chunks),
        "chunks_by_shard": by_shard,
        "ranges": ranges,
    }


def measure(operation, values):
    """Measure throughput and latency under concurrent execution."""

    def timed(value):
        start = time.perf_counter()
        operation(value)
        return (time.perf_counter() - start) * 1000

    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        start = time.perf_counter()
        latencies = list(pool.map(timed, values))
        seconds = time.perf_counter() - start

    latencies.sort()

    return {
        "operations": len(values),
        "seconds": seconds,
        "ops_s": len(values) / seconds,
        "p50_ms": statistics.median(latencies),
        "p95_ms": latencies[
            math.ceil(len(latencies) * 0.95) - 1
        ],
        "errors": 0,
    }


results = {
    "mongodb": client.server_info()["version"],
    "pymongo": pymongo.version,
    "seed_documents": SEED,
    "insert_documents": INSERTS,
    "workers": WORKERS,
    "write_concern": {
        "w": "majority",
        "j": True,
    },
    "date_utc": datetime.now(timezone.utc).isoformat(),
    "runs": [],
}


for repeat in range(1, 4):

    # Alternate order to reduce benchmark order bias.
    candidates = (
        ["ranged", "hashed"]
        if repeat % 2
        else ["hashed", "ranged"]
    )

    for candidate in candidates:

        col = db.event_pages
        col.drop()

        # Identical indexes for both candidates.
        # This isolates shard routing from index maintenance differences.
        col.create_index([("_id", "hashed")])

        col.create_index(
            [
                ("event.type", 1),
                ("event.starts_at", 1),
            ]
        )

        col.create_index(
            [
                ("performer_ids", 1),
                ("event.starts_at", 1),
            ]
        )

        # Compare ranged and hashed shard keys.
        key = {
            "_id": 1 if candidate == "ranged" else "hashed"
        }

        args = (
            {"numInitialChunks": 4}
            if candidate == "hashed"
            else {}
        )

        client.admin.command(
            "shardCollection",
            col.full_name,
            key=key,
            **args,
        )

        # For ranged sharding, move the lower half of the key range
        # to s2. New ascending IDs will fall into the upper range.
        if candidate == "ranged":

            client.admin.command(
                "split",
                col.full_name,
                middle={"_id": SEED // 2 + 1},
            )

            client.admin.command(
                "moveChunk",
                col.full_name,
                find={"_id": 0},
                to="s2",
                _waitForDelete=True,
            )

        # Seed the collection with 20,000 documents.
        for offset in range(1, SEED + 1, 1000):

            col.insert_many(
                [
                    document(i)
                    for i in range(offset, offset + 1000)
                ]
            )

        before = shard_distribution(col)
        chunks_before = chunk_distribution(col)

        # Warm up reads and the connection pool outside measurements.
        measure(
            lambda i: col.find_one({"_id": i}),
            list(range(1, 1001)),
        )

        rng = random.Random(42)

        points = [
            rng.randrange(1, SEED + 1)
            for _ in range(4000)
        ]

        ranges = [
            rng.randrange(1, SEED - 100)
            for _ in range(2000)
        ]

        point = lambda i: col.find_one({"_id": i})

        scan = lambda i: list(
            col.find(
                {
                    "_id": {
                        "$gte": i,
                        "$lt": i + 100,
                    }
                }
            )
            .sort("_id", 1)
            .limit(20)
        )

        # Warm up range queries.
        measure(scan, ranges[:200])

        metrics = {
            "point_read": measure(point, points),
            "range_read": measure(scan, ranges),
        }

        # Generate documents outside the timed section.
        # IDs are submitted in ascending order.
        documents = [
            document(i)
            for i in range(SEED + 1, SEED + INSERTS + 1)
        ]

        metrics["insert"] = measure(
            col.insert_one,
            documents,
        )

        after = shard_distribution(col)
        chunks_after = chunk_distribution(col)

        # Verify that all documents were inserted.
        assert (
            sum(v["documents"] for v in before.values())
            == SEED
        )

        assert (
            sum(v["documents"] for v in after.values())
            == SEED + INSERTS
        )

        # Calculate how many new documents each shard received.
        insert_by_shard = {
            shard: (
                after[shard]["documents"]
                - before[shard]["documents"]
            )
            for shard in after
        }

        # Compare targeted queries with scatter-gather queries.
        query_comparison = {
            "targeted_by_id": {
                "filter": {
                    "_id": 100,
                },
                "explain": explain_query(
                    col,
                    {"_id": 100},
                ),
            },

            "range_by_id": {
                "filter": {
                    "_id": {
                        "$gte": 100,
                        "$lt": 200,
                    }
                },
                "explain": explain_query(
                    col,
                    {
                        "_id": {
                            "$gte": 100,
                            "$lt": 200,
                        }
                    },
                ),
            },

            "scatter_gather_by_event_type": {
                "filter": {
                    "event.type": "concert",
                },
                "explain": explain_query(
                    col,
                    {"event.type": "concert"},
                ),
            },
        }

        run = {
            "repeat": repeat,
            "candidate": candidate,
            "key": key,

            "before": before,
            "after": after,
            "insert_by_shard": insert_by_shard,

            "chunks_before": chunks_before,
            "chunks_after": chunks_after,

            "query_comparison": query_comparison,

            "routing": {
                "point": query_comparison[
                    "targeted_by_id"
                ]["explain"]["shards"],

                "range": query_comparison[
                    "range_by_id"
                ]["explain"]["shards"],

                "scatter_gather": query_comparison[
                    "scatter_gather_by_event_type"
                ]["explain"]["shards"],
            },

            "metrics": metrics,
        }

        results["runs"].append(run)

        print(
            json.dumps(run),
            flush=True,
        )


# Save all benchmark results.
output = Path("docs/performance/mongo_sharding.json")
output.parent.mkdir(parents=True, exist_ok=True)

output.write_text(
    json.dumps(results, indent=2) + "\n"
)

print(f"\nBenchmark results saved to {output}")

client.close()
