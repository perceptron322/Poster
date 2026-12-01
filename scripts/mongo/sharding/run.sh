#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
compose=(docker compose -p "poster-shard-bench-$$" -f scripts/mongo/sharding/compose.yaml)
source scripts/mongo/sharding/cluster.sh
trap cleanup_cluster EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
start_cluster
"${PYTHON:-python3}" scripts/mongo/sharding/bench.py
