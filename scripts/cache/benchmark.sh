#!/usr/bin/env bash
set -euo pipefail

URL="${URL:-http://localhost:8081/api/v1/reports/events}"
REQUESTS="${REQUESTS:-100}"
KEY="poster:cache:report:events:v1"

if ! command -v curl >/dev/null; then
    echo "Не установлен curl"
    exit 1
fi

if ! docker compose exec -T redis redis-cli PING | grep -q PONG; then
    echo "Redis недоступен"
    exit 1
fi

tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT

request() {
    local result code time
    result=$(curl -sS -o /dev/null -w '%{http_code} %{time_total}' "$URL")
    read -r code time <<< "$result"

    if [[ "$code" != "200" ]]; then
        echo "HTTP ошибка: $code"
        exit 1
    fi

    echo "$time"
}

echo "== Cache-Aside benchmark =="
echo "URL: $URL"
echo "Запросов: $REQUESTS"

echo
echo "== Холодный кэш =="

docker compose exec -T redis redis-cli DEL "$KEY" >/dev/null

cold=$(request)

if [[ "$(docker compose exec -T redis redis-cli EXISTS "$KEY" | tr -d '\r')" != "1" ]]; then
    echo "Ключ не появился в Redis после запроса"
    exit 1
fi

echo "MISS: ${cold} сек."

echo
echo "== Прогрев и замеры HIT =="

for ((i=1; i<=REQUESTS; i++)); do
    request >> "$tmp"
done

echo "Получено HIT-запросов: $REQUESTS"

python3 - "$cold" "$REQUESTS" "$tmp" <<'PY'
import sys
import statistics

cold = float(sys.argv[1])
expected_hits = int(sys.argv[2])

with open(sys.argv[3]) as f:
    times = [float(x.strip()) for x in f if x.strip()]

if len(times) != expected_hits:
    raise SystemExit("Количество замеров не совпадает")

times.sort()

def percentile(values, p):
    return values[min(len(values)-1, int((len(values)-1)*p))]

hits = len(times)
misses = 1
total = hits + misses

print("\n========== РЕЗУЛЬТАТЫ ==========")
print(f"Всего запросов:       {total}")
print(f"Cache HIT:            {hits}")
print(f"Cache MISS:           {misses}")
print(f"Hit Rate:             {hits / total * 100:.2f}%")
print(f"Miss Rate:            {misses / total * 100:.2f}%")
print(f"Время MISS:           {cold * 1000:.3f} мс")
print(f"Среднее время HIT:    {statistics.mean(times) * 1000:.3f} мс")
print(f"Минимальное время HIT:{min(times) * 1000:.3f} мс")
print(f"Максимальное время HIT:{max(times) * 1000:.3f} мс")
print(f"Медиана HIT:          {statistics.median(times) * 1000:.3f} мс")
print(f"p95 HIT:              {percentile(times, 0.95) * 1000:.3f} мс")
print("================================")
PY
