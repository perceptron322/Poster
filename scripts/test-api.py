"""Black-box checks. PostgreSQL 16 and MongoDB 7 run in disposable containers."""
import argparse
import concurrent.futures
import contextlib
import datetime as dt
import http.cookiejar
import json
import os
from pathlib import Path
import secrets
import subprocess
import threading
import time
import urllib.error
import urllib.request

from stampede import exercise_stampede

ROOT = Path(__file__).resolve().parents[1]


def run(*args, **kwargs):
    return subprocess.run(args, cwd=ROOT, check=True, text=True, **kwargs)


class Client:
    def __init__(self, base):
        self.base = base
        self.cookies = http.cookiejar.CookieJar()
        self.http = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.cookies))

    def call(self, method, path, status=200, body=None, headers=None):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(self.base + path, data=data, method=method,
                                     headers={"Content-Type": "application/json", **(headers or {})})
        try:
            response = self.http.open(req, timeout=8)
        except urllib.error.HTTPError as err:
            response = err
        with response:
            raw = response.read()
            assert response.status == status, (method, path, response.status, raw, status)
            correlation = response.headers.get("X-Correlation-ID")
            assert correlation and len(correlation) <= 64, "Missing correlation ID"
            if headers and headers.get("X-Correlation-ID"):
                assert correlation == headers["X-Correlation-ID"]
            value = json.loads(raw) if raw else None
            if status >= 400:
                assert "code" in value and "message" in value, value
            return value


def wait_for(probe, attempts=100):
    for _ in range(attempts):
        try:
            if probe():
                return
        except (urllib.error.URLError, subprocess.CalledProcessError, AssertionError):
            pass
        time.sleep(0.15)
    raise RuntimeError("Сервис не перешёл в ожидаемое состояние")


def redis_cli(container, admin_user, admin_password, *args):
    return run("docker", "exec", container, "redis-cli", "--user", admin_user,
               "-a", admin_password, "--no-auth-warning", "--raw", *args,
               capture_output=True).stdout.strip()


def sentinel_cli(container, username, password, *args):
    return run("docker", "exec", container, "redis-cli", "--user", username,
               "-a", password, "--no-auth-warning", "--raw", *args,
               capture_output=True).stdout.strip()


def exercise(base, sql, mongo, redis_master, redis_replica, sentinels, redis_admin_user,
             redis_admin_password, sentinel_client_user, sentinel_client_password, stampede_output=None):
    with urllib.request.urlopen(base + "/", timeout=5) as response:
        assert response.url == base + "/swagger/"
        assert b"SwaggerUIBundle(" in response.read()
    with urllib.request.urlopen(base + "/openapi.yaml", timeout=5) as response:
        assert response.headers.get_content_type() == "application/yaml"
        assert response.read() == (ROOT / "docs/openapi.yaml").read_bytes()
    guest = Client(base)
    api = "/api/v1"
    events, orders = api + "/events", api + "/orders"
    cabinet = api + "/me/orders"
    organizer, buyer, other = (Client(base) for _ in range(3))
    password = secrets.token_urlsafe(18)
    for i, client in enumerate([organizer, buyer, other]):
        u = client.call("POST", api + "/auth/register", 201,
                        {"name": "Участник", "email": f"user{i}@example.org", "password": password})
        assert u["role"] == "customer" and client.call("GET", api + "/me") == u
    buyer.call("POST", api + "/auth/register", 409,
               {"name": "Дубль", "email": "USER1@example.org", "password": password})
    cookie = next(iter(buyer.cookies))
    assert cookie.has_nonstandard_attr("HttpOnly") and cookie.get_nonstandard_attr("SameSite") == "Strict"
    buyer.call("POST", api + "/auth/logout", 204)
    guest.call("GET", api + "/me", 401, headers={"Cookie": f"{cookie.name}={cookie.value}"})
    buyer.call("GET", api + "/me", 401)
    buyer.call("POST", api + "/auth/login", 401, {"email": "user1@example.org", "password": "incorrect"})
    buyer.call("POST", api + "/auth/login", 200, {"email": "USER1@example.org", "password": password})
    guest.call("POST", orders, 401, {"event_id": 1, "quantity": 1})
    other.call("POST", events, 403, {})
    other.call("POST", api + "/auth/logout", 403, headers={"Origin": "https://foreign.example"})
    sql("UPDATE users SET role='organizer' WHERE email IN ('user0@example.org','user2@example.org')")
    sql("INSERT INTO locations(name,address,capacity) VALUES ('Зал','Центр',3),('Сцена','Парк',1)")
    locations = guest.call("GET", api + "/locations")
    hall, stage = (place["id"] for place in locations)
    assert guest.call("GET", api + "/locations?limit=1&offset=1") == [locations[1]]
    start = dt.datetime.now(dt.timezone.utc).replace(microsecond=0) + dt.timedelta(days=2)
    next_day = start + dt.timedelta(days=1)
    body = {"title": "Concert Alpha 100%", "description": "Программа", "cover": "https://example.org/a.jpg",
            "starts_at": start.isoformat(), "duration_minutes": 90, "type": "concert",
            "ticket_price": "10.95", "location_id": hall}
    organizer.call("POST", events, 400, {**body, "ticket_price": "0"})
    organizer.call("POST", events, 400, {**body, "starts_at": "2000-01-01T00:00:00Z"})
    first = organizer.call("POST", events, 201, body)
    eid = first["id"]
    path = f"{events}/{eid}"
    assert first["available"] == 3
    guest.call("GET", path)
    popular = guest.call("GET", events + "/popular")
    assert any(item["event_id"] == eid and item["views"] >= 1 for item in popular)
    reservation_path = path + "/reservations"
    reservation = organizer.call("POST", reservation_path, 201, {})
    assert reservation["reservation_id"] and reservation["expires_at"]
    organizer.call("POST", reservation_path, 409, {})
    organizer.call("DELETE", reservation_path + "?reservation_id=" + reservation["reservation_id"], 204)
    page = path + "/page"
    content = {"summary": "Живая музыка", "details": {"genre": "jazz", "age_limit": 6},
               "program": [], "performer_ids": ["perf-0001"], "gallery": []}
    mongo("db.performers.insertOne({_id:'perf-0001',name:'Анна',kind:'musician',schemaVersion:Int32(1),updated_at:new Date()})")
    assert guest.call("GET", api + "/performers")[0]["name"] == "Анна"
    guest.call("GET", page, 404)
    guest.call("PUT", page, 401, content)
    other.call("PUT", page, 403, content)
    organizer.call("PUT", page, 400, {**content, "performer_ids": ["unknown"]})
    organizer.call("PUT", page, 400, {**content, "details": {"topic": "wrong type"}})
    published = organizer.call("PUT", page, 200, content)
    assert published["details"] == content["details"] and published["rating"] == {"count": 0, "avg": None}
    mongo("db.event_report_summary.insertOne({_id:'summary',by_type:[{_id:'concert',count:1}],by_rating_bucket:[],top_rated_events:[],refreshed_at:new Date(),source_collection:'event_pages'})")
    report = guest.call("GET", api + "/reports/events")
    assert report["source_collection"] == "event_pages" and report["by_type"][0]["_id"] == "concert"
    if stampede_output:
        exercise_stampede(base, mongo,
                          lambda *args: redis_cli(redis_master, redis_admin_user, redis_admin_password, *args),
                          stampede_output)
    for version in ("{}", "{schemaVersion:Int32(1)}"):
        mongo(f"db.event_pages.updateOne({{_id:{eid}}},[{{$unset:['schemaVersion','content']}},{{$set:{{summary:'V1'}}}},{{$set:{version}}}])")
        assert guest.call("GET", page)["summary"] == "V1"
        assert organizer.call("PUT", page, 200, content)["summary"] == content["summary"]
    assert guest.call("GET", path + "/reviews") == []
    buyer.call("POST", path + "/reviews", 409, {"rating": 5})
    organizer.call("POST", events, 409, body)
    second = other.call("POST", events, 201, {**body, "location_id": stage, "title": "Other"})
    assert len(guest.call("GET", events + "?q=alpha&type=concert")) == 1
    assert len(guest.call("GET", events + "?q=%25")) == 1
    assert guest.call("GET", events + "?q=missing") == []
    assert len(guest.call("GET", events + "?from=" + start.strftime("%Y-%m-%dT%H:%M:%SZ") +
                          "&to=" + next_day.strftime("%Y-%m-%dT%H:%M:%SZ"))) == 2
    assert len(organizer.call("GET", api + "/me/events")) == 1
    other.call("PATCH", path, 403, {"description": "Чужая правка"})
    organizer.call("PATCH", path, 409, {"location_id": stage})
    bookings = api + f"/locations/{hall}/bookings"
    assert guest.call("GET", bookings)[0]["event_id"] == eid
    moved = organizer.call("PATCH", path, 200, {"location_id": stage, "starts_at": next_day.isoformat()})
    assert moved["location"]["id"] == stage and guest.call("GET", bookings) == []
    organizer.call("PATCH", path, 200, {"location_id": hall, "starts_at": start.isoformat()})

    def buy(client, qty, status, key=None, event_id=eid):
        return client.call("POST", orders, status, {"event_id": event_id, "quantity": qty},
                           {"Idempotency-Key": key} if key else {})

    for qty in (0, 6):
        buy(buyer, qty, 400)
    paid = buy(buyer, 2, 201, "cart-1")
    assert paid["total_price"] == "21.90" and len(paid["tickets"]) == 2
    assert buy(buyer, 2, 201, "cart-1")["id"] == paid["id"]
    buy(buyer, 1, 409, "cart-1")
    organizer.call("PATCH", path, 409, {"ticket_price": "12"})
    organizer.call("PATCH", path, 200, {"description": "Новая программа"})
    assert guest.call("GET", path)["available"] == 1

    gate = threading.Barrier(2)

    def last_seat(client):
        # One response must be 201 and the other 409; send both requests concurrently.
        req = urllib.request.Request(base + orders, data=json.dumps({"event_id": eid, "quantity": 1}).encode(),
                                     headers={"Content-Type": "application/json"})
        gate.wait(timeout=8)
        try:
            response = client.http.open(req, timeout=8)
        except urllib.error.HTTPError as err:
            response = err
        with response:
            return response.status

    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(last_seat, [buyer, other])) == [201, 409]
    assert guest.call("GET", path)["available"] == 0
    assert sql(f"SELECT count(*) FROM tickets JOIN orders USING(order_id) WHERE event_id={eid}") == "3"

    order_path = cabinet + "/" + str(paid["id"])
    refund = order_path + "/refunds"
    ids = [t["id"] for t in paid["tickets"]]
    other.call("GET", order_path, 404)
    other.call("POST", refund, 404, {"ticket_ids": ids})
    buyer.call("POST", refund, 409, {"ticket_ids": [ids[0], 1000000]})
    assert buyer.call("GET", order_path) == paid
    part = buyer.call("POST", refund, 200, {"ticket_ids": [ids[0]]})
    assert part["status"] == "paid" and part["total_price"] == "10.95"
    buyer.call("POST", refund, 409, {"ticket_ids": [ids[0]]})
    full = buyer.call("POST", refund, 200, {"ticket_ids": [ids[1]]})
    assert buy(buyer, 2, 201, "cart-1")["id"] == paid["id"]
    assert full["status"] == "refunded" and full["total_price"] == "0.00"
    assert all(o["id"] != paid["id"] for o in buyer.call("GET", cabinet))
    assert guest.call("GET", path)["available"] == 2
    active = buy(buyer, 1, 201)
    cancelled = organizer.call("POST", path + "/cancel")
    assert cancelled["status"] == "cancelled"
    organizer.call("POST", path + "/cancel", 409)
    guest.call("GET", path, 404)
    guest.call("GET", page, 404)
    guest.call("GET", path + "/reviews", 404)
    assert mongo(f"db.event_pages.findOne({{_id:{eid}}}).event.status") == "cancelled"
    assert guest.call("GET", bookings) == []
    assert [e["id"] for e in guest.call("GET", events)] == [second["id"]]
    buy(buyer, 1, 409)
    after = buyer.call("GET", cabinet + "/" + str(active["id"]))
    assert after["status"] == "cancelled" and after["tickets"][0]["status"] == "cancelled"
    assert buyer.call("GET", order_path)["status"] == "refunded"
    large = int(sql("INSERT INTO locations(name,address,capacity) VALUES ('Фестиваль','Центр',5) RETURNING location_id"))
    premium = organizer.call("POST", events, 201, {**body, "location_id": large, "ticket_price": "99999999.99"})
    finished = events + "/" + str(premium["id"])
    organizer.call("PUT", finished + "/page", 200, content)
    five = buy(buyer, 5, 201, event_id=premium["id"])
    sql(f"UPDATE events SET datetime=now()-interval '1 day' WHERE event_id={premium['id']}")
    submitted = buyer.call("POST", finished + "/reviews", 201, {"rating": 4, "text": "Отлично"})
    assert submitted["rating"] == 4 and len(submitted["id"]) == 24
    buyer.call("POST", finished + "/reviews", 409, {"rating": 1})
    other.call("POST", finished + "/reviews", 403, {"rating": 1})
    assert guest.call("GET", finished + "/reviews") == [submitted]
    assert guest.call("GET", finished + "/page")["rating"] == {"count": 1, "avg": 4}
    assert mongo(f"db.event_pages.findOne({{_id:{premium['id']}}}).rating.count") == "1"
    assert five["total_price"] == "499999999.95"
    # Move a fixture into the past to test the cutoff without waiting for the clock.
    old = buy(buyer, 1, 201, event_id=second["id"])
    sql(f"UPDATE events SET datetime=now()-interval '1 minute' WHERE event_id={second['id']}")
    buyer.call("POST", cabinet + f"/{old['id']}/refunds", 409, {"ticket_ids": [old["tickets"][0]["id"]]})
    other.call("POST", events + f"/{second['id']}/cancel", 409)
    buy(buyer, 1, 409, event_id=second["id"])

    cached_id = 2147483647
    cached_event = {
        "id": cached_id, "title": "Redis replica failover probe", "description": "probe",
        "cover": "https://example.org/probe.jpg", "starts_at": "2027-01-01T00:00:00Z",
        "duration_minutes": 60, "type": "concert", "ticket_price": "10.00",
        "status": "published", "organizer_id": 1, "organizer_name": "Probe",
        "location": {"id": 1, "name": "Probe", "address": "Probe", "capacity": 10}, "available": 9,
    }
    event_path = events + "/" + str(cached_id)
    redis_cli(redis_master, redis_admin_user, redis_admin_password,
              "SET", f"poster:cache:event:v1:{cached_id}", json.dumps(cached_event), "EX", "300")
    assert guest.call("GET", event_path)["title"] == cached_event["title"]
    assert redis_cli(redis_master, redis_admin_user, redis_admin_password, "WAIT", "1", "10000") == "1"
    # Keep its network endpoint/DNS address present while it is unresponsive;
    # Sentinel needs the last known address to finish failure detection.
    run("docker", "pause", redis_master, stdout=subprocess.DEVNULL)
    def sentinel_elected_replica():
        return sentinel_cli(sentinels[0], sentinel_client_user, sentinel_client_password,
                            "-p", "26379", "SENTINEL", "get-master-addr-by-name",
                            "poster-master").splitlines() == ["poster-test-redis-replica", "6379"]

    wait_for(lambda: "role:master" in redis_cli(redis_replica, redis_admin_user,
                                                  redis_admin_password, "INFO", "replication"),
             attempts=600)
    wait_for(sentinel_elected_replica, attempts=600)
    elected = sentinel_cli(sentinels[0], sentinel_client_user, sentinel_client_password,
                           "-p", "26379", "SENTINEL", "get-master-addr-by-name", "poster-master")
    assert elected.splitlines() == ["poster-test-redis-replica", "6379"], elected
    wait_for(lambda: guest.call("GET", event_path)["title"] == cached_event["title"])
    run("docker", "stop", redis_replica, stdout=subprocess.DEVNULL)
    guest.call("GET", events + "/popular", 503)
    # Both cache nodes are down: the report must still come from MongoDB.
    assert guest.call("GET", api + "/reports/events")["source_collection"] == "event_pages"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--stampede-output", help="Run concurrent cold/warm/expired cache checks and save JSON")
    args = parser.parse_args()
    env = {**os.environ, "POSTGRES_PASSWORD": secrets.token_hex(20), "COOKIE_SECURE": "false"}
    network = run("docker", "network", "create", "poster-test-" + secrets.token_hex(5),
                  capture_output=True).stdout.strip()
    with contextlib.ExitStack() as cleanup:
        cleanup.callback(subprocess.run, ["docker", "network", "rm", network], stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL)
        redis_app_user = "poster_app"
        redis_app_password = secrets.token_hex(24)
        redis_admin_user = "poster_admin"
        redis_admin_password = secrets.token_hex(24)
        redis_replication_user = "poster_replication"
        redis_replication_password = secrets.token_hex(24)
        redis_sentinel_user = "poster_sentinel"
        redis_sentinel_password = secrets.token_hex(24)
        sentinel_client_user = "poster_sentinel_client"
        sentinel_client_password = secrets.token_hex(24)
        sentinel_peer_user = "poster_sentinel_peer"
        sentinel_peer_password = secrets.token_hex(24)
        redis_env = ["-e", f"REDIS_USER={redis_app_user}", "-e", f"REDIS_PASSWORD={redis_app_password}",
                     "-e", f"REDIS_ADMIN_USER={redis_admin_user}", "-e", f"REDIS_ADMIN_PASSWORD={redis_admin_password}",
                     "-e", f"REDIS_REPLICATION_USER={redis_replication_user}",
                     "-e", f"REDIS_REPLICATION_PASSWORD={redis_replication_password}",
                     "-e", f"REDIS_SENTINEL_USER={redis_sentinel_user}",
                     "-e", f"REDIS_SENTINEL_PASSWORD={redis_sentinel_password}",
                     "-e", f"REDIS_SENTINEL_CLIENT_USER={sentinel_client_user}",
                     "-e", f"REDIS_SENTINEL_CLIENT_PASSWORD={sentinel_client_password}",
                     "-e", f"REDIS_SENTINEL_PEER_USER={sentinel_peer_user}",
                     "-e", f"REDIS_SENTINEL_PEER_PASSWORD={sentinel_peer_password}",
                     "-e", "REDIS_MASTER_NAME=poster-master"]
        redis_mounts = ["-v", str(ROOT / "config/redis/redis.conf") + ":/usr/local/etc/redis/redis.conf:ro",
                        "-v", str(ROOT / "scripts/redis/redis-start.sh") + ":/usr/local/bin/redis-start.sh:ro"]
        # Keep the stopped container attached to the network so its Redis DNS
        # alias remains resolvable while Sentinel marks it down and promotes.
        redis_master = run("docker", "run", "-d", "--network", network,
                           "--network-alias", "redis", "-p", "127.0.0.1::6379", *redis_env, *redis_mounts,
                           "-e", "REDIS_NODE_NAME=redis",
                           "--entrypoint", "/bin/sh", "redis:7.4-alpine", "/usr/local/bin/redis-start.sh", "master",
                           capture_output=True).stdout.strip()
        cleanup.callback(subprocess.run, ["docker", "rm", "-f", redis_master], stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL)
        redis_replica = run("docker", "run", "-d", "--network", network,
                            "--network-alias", "poster-test-redis-replica", "-p", "127.0.0.1::6379",
                            *redis_env, "-e", "REDIS_NODE_NAME=poster-test-redis-replica", *redis_mounts,
                            "--entrypoint", "/bin/sh", "redis:7.4-alpine",
                            "/usr/local/bin/redis-start.sh", "replica",
                            capture_output=True).stdout.strip()
        cleanup.callback(subprocess.run, ["docker", "rm", "-f", redis_replica], stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL)

        sentinel_mounts = ["-v", str(ROOT / "scripts/redis/sentinel-start.sh") + ":/usr/local/bin/sentinel-start.sh:ro"]
        sentinels = []
        for index in range(1, 4):
            sentinel = run("docker", "run", "--rm", "-d", "--network", network,
                           "--network-alias", f"poster-test-sentinel-{index}", *redis_env,
                           *sentinel_mounts, "--entrypoint", "/bin/sh", "redis:7.4-alpine",
                           "/usr/local/bin/sentinel-start.sh", capture_output=True).stdout.strip()
            sentinels.append(sentinel)
            cleanup.callback(subprocess.run, ["docker", "rm", "-f", sentinel], stdout=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL)
        wait_for(lambda: redis_cli(redis_master, redis_admin_user, redis_admin_password,
                                   "INFO", "replication").find("role:master") >= 0 and
                 redis_cli(redis_replica, redis_admin_user, redis_admin_password,
                           "INFO", "replication").find("master_link_status:up") >= 0)
        wait_for(lambda: sum(line == "name" for line in sentinel_cli(
            sentinels[0], sentinel_client_user, sentinel_client_password, "-p", "26379",
            "SENTINEL", "sentinels", "poster-master").splitlines()) == 2)
        redis_master_port = run("docker", "port", redis_master, "6379", capture_output=True).stdout.strip().split(":")[-1]
        redis_replica_port = run("docker", "port", redis_replica, "6379", capture_output=True).stdout.strip().split(":")[-1]
        env.update(REDIS_USER=redis_app_user, REDIS_PASSWORD=redis_app_password,
                   REDIS_ADMIN_USER=redis_admin_user, REDIS_ADMIN_PASSWORD=redis_admin_password,
                   REDIS_REPLICATION_USER=redis_replication_user,
                   REDIS_REPLICATION_PASSWORD=redis_replication_password,
                   REDIS_SENTINEL_USER=redis_sentinel_user,
                   REDIS_SENTINEL_PASSWORD=redis_sentinel_password,
                   REDIS_SENTINEL_CLIENT_USER=sentinel_client_user,
                   REDIS_SENTINEL_CLIENT_PASSWORD=sentinel_client_password,
                   REDIS_SENTINEL_PEER_USER=sentinel_peer_user,
                   REDIS_SENTINEL_PEER_PASSWORD=sentinel_peer_password,
                   REDIS_MASTER_NAME="poster-master", REDIS_DB="0",
                   REDIS_URL=f"redis://{redis_app_user}:{redis_app_password}@127.0.0.1:{redis_master_port}/0",
                   REDIS_REPLICA_URL=f"redis://{redis_app_user}:{redis_app_password}@127.0.0.1:{redis_replica_port}/0")

        container = run("docker", "run", "--rm", "-d", "--network", network,
                    "--network-alias", "poster-test-db", "-e", "POSTGRES_PASSWORD", "-e", "POSTGRES_DB=poster_test",
                    "-p", "127.0.0.1::5432", "postgres:16", env=env, capture_output=True).stdout.strip()
        cleanup.callback(subprocess.run, ["docker", "rm", "-f", container], stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL)
        env.update(MONGO_INITDB_ROOT_USERNAME="poster", MONGO_INITDB_ROOT_PASSWORD=secrets.token_hex(20))
        mongo_container = run("docker", "run", "--rm", "-d", "--network", network,
                              "--network-alias", "poster-test-mongo", "-e", "MONGO_INITDB_ROOT_USERNAME",
                              "-e", "MONGO_INITDB_ROOT_PASSWORD", "-p", "127.0.0.1::27017",
                              "--entrypoint", "bash", "mongo:7.0", "-c",
                              "openssl rand -base64 756 > /data/db/keyfile && chmod 400 /data/db/keyfile "
                              "&& chown 999:999 /data/db/keyfile && exec docker-entrypoint.sh mongod "
                              "--replSet rs0 --bind_ip_all --keyFile /data/db/keyfile",
                              env=env, capture_output=True).stdout.strip()
        cleanup.callback(subprocess.run, ["docker", "rm", "-f", mongo_container],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        mongo_port = run("docker", "port", mongo_container, "27017", capture_output=True).stdout.strip().split(":")[-1]
        mongo_cmd = ["docker", "exec", mongo_container, "sh", "-c",
                     'exec mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" '
                     '--authenticationDatabase admin test_content "$@"', "sh"]
        def mongo(js):
            return run(*mongo_cmd, "--eval", js, capture_output=True).stdout.strip()

        wait_for(lambda: subprocess.run([*mongo_cmd, "--eval", "db.runCommand({ping:1})"], capture_output=True).returncode == 0)
        run(*mongo_cmd, "--eval", 'rs.initiate({_id:"rs0",members:[{_id:0,host:"localhost:27017"}]})',
            stdout=subprocess.DEVNULL)
        wait_for(lambda: mongo("db.hello().isWritablePrimary") == "true")
        run("docker", "cp", str(ROOT / "scripts/mongo/01_schema.js"), mongo_container + ":/tmp/schema.js")
        run(*mongo_cmd, "--file", "/tmp/schema.js", stdout=subprocess.DEVNULL)
        env.pop("MONGO_URI", None)
        env.update(MONGO_HOST="127.0.0.1", MONGO_PORT=mongo_port, MONGO_DB="test_content", MONGO_USER="poster",
                   MONGO_PASSWORD=env["MONGO_INITDB_ROOT_PASSWORD"])
        pg_port = run("docker", "port", container, "5432", capture_output=True).stdout.strip().split(":")[-1]
        def sql(statement, database="poster_test"):
            return run("docker", "exec", "-i", container, "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
                       "-U", "postgres", "-d", database, input=statement, capture_output=True).stdout.strip()

        wait_for(lambda: subprocess.run(["docker", "exec", container, "pg_isready", "-h", "127.0.0.1"],
                                        capture_output=True).returncode == 0)
        sql("CREATE DATABASE legacy")
        for migration in sorted((ROOT / "migrations").glob("*.up.sql"))[:8]:
            sql(migration.read_text(), "legacy")
        sql((ROOT / "scripts/seed.sql").read_text(), "legacy")
        app_password = secrets.token_hex(20)
        # Exercise role creation both before and after the account migration.
        role_script = (ROOT / "scripts/security/roles.sql").read_text()
        def apply_roles(database):
            values = {"admin_pass": secrets.token_hex(20), "app_pass": app_password,
                      "analyst_pass": secrets.token_hex(20)}
            sql("".join(f"\\set {k} {v}\n" for k, v in values.items()) + role_script, database)
        apply_roles("legacy")
        for db_name in ("legacy", "poster_test"):
            dsn = f"postgres://postgres:{env['POSTGRES_PASSWORD']}@127.0.0.1:{pg_port}/{db_name}?sslmode=disable"
            env.update(DATABASE_URL=dsn, DB_URL=dsn)
            run("make", "-e", "migrate", env=env)
            run("make", "-e", "migrate", env=env)
        assert sql("SELECT has_table_privilege('app_user','user_sessions','INSERT')", "legacy") == 't'
        assert sql("SELECT has_table_privilege('analyst_user','user_credentials','SELECT')", "legacy") == 'f'
        apply_roles("poster_test")
        assert sql("SELECT has_table_privilege('analyst_user','user_credentials','SELECT')") == 'f'
        assert sql("SELECT has_table_privilege('analyst_user','user_sessions','SELECT')") == 'f'
        app_database_url = f"postgres://app_user:{app_password}@poster-test-db:5432/poster_test?sslmode=disable"
        env["DATABASE_URL"] = app_database_url
        assert sql("SELECT count(*) FROM users", "legacy") == "3"
        assert sql("SELECT count(*) FROM location_bookings", "legacy") == "2"
        api_env = {
            "SERVER_PORT": "8081", "DATABASE_URL": app_database_url,
            "MONGO_URI": f"mongodb://poster:{env['MONGO_INITDB_ROOT_PASSWORD']}@poster-test-mongo:27017/?authSource=admin&directConnection=true",
            "MONGO_DB": "test_content", "COOKIE_SECURE": "false",
            "REDIS_URL": "", "REDIS_REPLICA_URL": "",
            "REDIS_SENTINEL_ADDRS": "poster-test-sentinel-1:26379,poster-test-sentinel-2:26379,poster-test-sentinel-3:26379",
            "REDIS_MASTER_NAME": "poster-master", "REDIS_USER": redis_app_user,
            "REDIS_PASSWORD": redis_app_password, "REDIS_DB": "0",
            "REDIS_SENTINEL_CLIENT_USER": sentinel_client_user,
            "REDIS_SENTINEL_CLIENT_PASSWORD": sentinel_client_password,
        }
        api_args = ["docker", "run", "--rm", "-d", "--network", network,
                    "--name", "poster-test-api", "-p", "127.0.0.1::8081",
                    "-v", str(ROOT / "bin/api") + ":/app:ro", "--entrypoint", "/app"]
        for key, value in api_env.items():
            api_args.extend(["-e", f"{key}={value}"])
        api_args.append("redis:7.4-alpine")
        api_container = run(*api_args, capture_output=True).stdout.strip()
        cleanup.callback(subprocess.run, ["docker", "rm", "-f", api_container], stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL)
        api_port = run("docker", "port", api_container, "8081", capture_output=True).stdout.strip().split(":")[-1]
        base = f"http://127.0.0.1:{api_port}"
        wait_for(lambda: Client(base).call("GET", "/readyz") == {"status": "ok"})
        exercise(base, sql, mongo, redis_master, redis_replica, sentinels, redis_admin_user,
                 redis_admin_password, sentinel_client_user, sentinel_client_password, args.stampede_output)
        run("docker", "stop", mongo_container, stdout=subprocess.DEVNULL)
        Client(base).call("GET", "/readyz", 503)
        Client(base).call("GET", "/api/v1/performers", 503)
        Client(base).call("GET", "/api/v1/events", 200)
        run("docker", "stop", container, stdout=subprocess.DEVNULL)
        Client(base).call("GET", "/readyz", 503)
    print("OK: PostgreSQL, MongoDB, Redis Sentinel failover и сквозные сценарии HTTP API")


if __name__ == "__main__":
    main()
