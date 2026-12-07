#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../../.."
mkdir -p docs/performance

RUNS=${RUNS:-11}
WARMUP=${WARMUP:-2}

# 1. Собираем сырые данные
docker compose exec -T -e RUNS="$RUNS" -e WARMUP="$WARMUP" mongo sh -c \
  'mongosh --quiet --norc -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin "$MONGO_INITDB_DATABASE" --file /scripts/mongo/optimization/bench.js' \
  > docs/performance/mongo_query_optimization_raw.jsonl

# 2. Обрабатываем данные: считаем среднее время (для дробных мс) и медиану документов
python3 - <<'PY'
import json
from pathlib import Path

raw_path = Path('docs/performance/mongo_query_optimization_raw.jsonl')
json_path = Path('docs/performance/mongo_query_optimization.json')
md_path = Path('docs/performance/mongo_query_optimization.md')

rows = []
for line in raw_path.read_text(encoding='utf-8').splitlines():
    line = line.strip()
    if line:
        try:
            rows.append(json.loads(line))
        except json.JSONDecodeError:
            continue

if len(rows) != 4:
    raise SystemExit(f'Ожидалось 4 результата, получено: {len(rows)}. Проверь {raw_path}')

# Сохраняем красивый JSON
with open(json_path, 'w', encoding='utf-8') as f:
    json.dump(rows, f, indent=2, ensure_ascii=False)

# Функция для расчета среднего времени из массива sample
def get_mean_time(row):
    times = [run['executionTimeMillis'] for run in row.get('sample', [])]
    if not times:
        return 0.0
    return sum(times) / len(times)

HEADERS = [
    'Запрос', 'Этап', 
    'executionTimeMillis, среднее (мс)', # Меняем на среднее для дробных чисел!
    'totalDocsExamined, медиана',
    'totalKeysExamined, медиana', 
    'Возвращено документов, медиана'
]

cells = [
    [
        r['query'], r['phase'],
        f"{get_mean_time(r):.2f}",          # <-- Форматируем как float с 2 знаками (например, 0.45)
        f"{r['medianTotalDocsExamined']}",
        f"{r['medianTotalKeysExamined']}",
        f"{r['medianReturnedDocuments']}"
    ]
    for r in rows
]

# Вычисляем ширину колонок
widths = [max(len(h), max(len(str(c[i])) for c in cells)) for i, h in enumerate(HEADERS)]

def fmt_row(values, align_right=(False, False, True, True, True, True)):
    return '| ' + ' | '.join(
        str(v).rjust(w) if right else str(v).ljust(w)
        for v, w, right in zip(values, widths, align_right)
    ) + ' |'

lines = [fmt_row(HEADERS),
         '|' + '|'.join('-' * (w + 2) for w in widths) + '|']
lines += [fmt_row(c) for c in cells]

md_path.write_text('\n'.join(lines) + '\n', encoding='utf-8')

print('\n' + '\n'.join(lines))
print(f'\n✅ Полный структурированный JSON сохранён в: {json_path}')
print(f'✅ Таблица результатов (Markdown) сохранена в: {md_path}')
PY