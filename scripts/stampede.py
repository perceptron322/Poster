"""Concurrent report requests against the disposable test-api environment."""
import concurrent.futures
import datetime as dt
import json
from pathlib import Path
import threading
import time
import urllib.request


def exercise_stampede(base, mongo, redis_command, output_path, clients=64):
    key = "poster:cache:report:events:v1"
    results = []

    def burst(label):
        start = threading.Barrier(clients)

        def request(index):
            correlation_id = f"stampede-{label}-{index}"
            req = urllib.request.Request(base + "/api/v1/reports/events",
                                         headers={"X-Correlation-ID": correlation_id})
            start.wait(timeout=15)
            before = time.perf_counter()
            with urllib.request.urlopen(req, timeout=10) as response:
                value = json.load(response)
                assert response.status == 200 and value["source_collection"] == "event_pages"
                assert response.headers["X-Correlation-ID"] == correlation_id
                assert response.headers["X-Cache-Status"] in ("HIT (Redis)", "MISS (MongoDB)")
                return (time.perf_counter() - before) * 1000

        with concurrent.futures.ThreadPoolExecutor(max_workers=clients) as pool:
            times = sorted(pool.map(request, range(clients)))
        loads = int(mongo("db.system.profile.countDocuments({'command.find':'event_report_summary'})"))
        results.append({"phase": label, "requests": clients, "http_200": len(times),
                        "mongo_find_count": loads, "p50_ms": round(times[len(times)//2], 3),
                        "p95_ms": round(times[int((len(times)-1)*0.95)], 3), "max_ms": round(times[-1], 3)})
        return loads

    def reset_profile():
        mongo("db.setProfilingLevel(0); db.system.profile.drop(); db.setProfilingLevel(2)")

    try:
        redis_command("DEL", key)
        reset_profile()
        assert burst("cold") == 1, results
        reset_profile()
        assert burst("warm") == 0, results
        # Expiration is forced only for this test's report key, not the application TTL.
        redis_command("PEXPIRE", key, "100")
        time.sleep(0.15)
        assert redis_command("EXISTS", key) == "0"
        reset_profile()
        assert burst("expired") == 1, results
    finally:
        mongo("db.setProfilingLevel(0)")

    result = {"recorded_at": dt.datetime.now(dt.timezone.utc).isoformat(),
              "scope": "one API process, real MongoDB and Redis in disposable containers",
              "concurrency": clients, "phases": results}
    target = Path(output_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print("Stampede checks passed: " + json.dumps(results, ensure_ascii=False))
