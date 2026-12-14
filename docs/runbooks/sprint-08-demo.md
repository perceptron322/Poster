# Спринт 8: демонстрация и отказы

## Воспроизводимая проверка на временных данных

Требуются Docker, Go 1.27, Make, Python 3 и `golang-migrate`. Из корня репозитория:

```bash
make GOFLAGS=-mod=readonly test-stampede
```

Команда собирает API, сравнивает холодный кэш с защитой и без неё на моделируемом источнике, затем создаёт временные PostgreSQL, MongoDB Replica Set и Redis master/replica. Выполняются HTTP-сценарии покупки, возврата, отмены, ошибок, чтения с replica и три серии по 64 одновременных запроса к отчёту. Контейнеры и сеть удаляются по завершении; существующие данные Compose не используются. Профилирование MongoDB включается только в тестовой базе и выключается после замеров.

Результат записывается в [performance/stampede.json](../performance/stampede.json). Проверяемые условия: 64 HTTP 200 в каждой серии; одно MongoDB `find` на холодном и истёкшем кэше, ноль — на прогретом. TTL сокращается до 100 мс только у тестового ключа; рабочий TTL остаётся 10 минут. Методика и ограничения: [performance/stampede.md](../performance/stampede.md).

## Локальная демонстрация

```bash
make setup
# Только для учебной базы: команда очищает связанные SQL-таблицы.
make seed-demo
make mongo-seed
make report-refresh
make -s GOFLAGS=-mod=readonly run > /tmp/poster-demo.jsonl 2>&1
```

В другом терминале:

```bash
curl -i -H 'X-Correlation-ID: demo-report-01' \
  http://localhost:8081/api/v1/reports/events
curl -i -H 'X-Correlation-ID: demo-report-02' \
  http://localhost:8081/api/v1/reports/events
jq -c 'select(.correlation_id == "demo-report-01")' /tmp/poster-demo.jsonl
```

Ответ возвращает `X-Correlation-ID` и `X-Cache-Status`. Для холодного ключа в журнале присутствуют `cache_source_load`, `cache_result`, `http_request`; для прогретого — `cache_result` с `cache_status=hit` и `http_request`. При необходимости холодного старта после `report-refresh` удалите только ключ отчёта:

```bash
docker compose exec -T redis sh -c 'redis-cli --user "$REDIS_ADMIN_USER" -a "$REDIS_ADMIN_PASSWORD" --no-auth-warning DEL poster:cache:report:events:v1'
```

Свой ID принимается, если содержит 1–64 ASCII-символа из `A–Z a–z 0–9 . _ -`; иначе генерируется случайный ID. Он предназначен для диагностики и не даёт прав доступа. Каждая строка приложения — JSON с `time`, `level`, `msg`. HTTP-записи содержат `correlation_id`, `method`, шаблон `route`, `status`, `bytes`, `duration_ms`. События кэша содержат `cache_key`, `source`, `cache_status`, а для промахов — `shared` и `success`. Ошибки записываются с типом и безопасным кодом, без сырых SQL-диагностик.

Query string, тело запроса, Authorization, Cookie и токены резервов в HTTP-журнал не записываются. Фоновые и стартовые сообщения не имеют correlation ID. Общая загрузка кэша сохраняет ID инициатора; каждый ожидающий запрос получает собственные `cache_result` и `http_request`. Отмена одного клиента не прерывает общую загрузку; время работы общей загрузки ограничено 5 секундами и контекстом драйверов.

## Сценарии отказов

Ручные команды ниже останавливают сервисы текущего учебного Compose. Для изолированной проверки используйте `test-stampede` выше.

| Отказ | Воспроизведение | Ожидаемое поведение | Восстановление |
| --- | --- | --- | --- |
| Redis master | `docker compose stop redis` | Уже реплицированный кэш читается с replica; незакэшированные карточки/отчёт читаются из PostgreSQL/MongoDB. Запись резервов недоступна, `/readyz` — 503. | `docker compose up -d --wait redis redis-replica` |
| Оба Redis | `docker compose stop redis redis-replica` | Карточки/отчёт используют постоянный источник; рейтинг и резервирование возвращают контролируемую ошибку 503. Одновременные чтения одного ключа объединяются внутри процесса. | `docker compose up -d --wait redis redis-replica` |
| MongoDB | `docker compose stop mongo` | Страницы и исполнители недоступны, `/readyz` — 503. Прогретый отчёт может обслуживаться из Redis; промах отчёта — 503. SQL-каталог остаётся доступен. | `docker compose up -d --wait mongo` |
| PostgreSQL | `docker compose stop db` | Операции, которым нужен SQL, и `/readyz` возвращают 503. Ранее закэшированная карточка может читаться до TTL. | `docker compose up -d --wait db` |
| Перезапуск Redis | `make test-redis-restart` | Скрипт проверяет ACL, AOF и сохранение тестового ключа после штатного перезапуска. Это не доказательство отсутствия потерь при аварии питания. | Скрипт ждёт healthy и удаляет свой ключ. |
| Отказ master после репликации | `make redis-replication-test` | Доставка подтверждается `WAIT 1`; после остановки master чтение идёт с replica. Автоматического повышения replica нет. | Скрипт запускает оба узла в обработчике завершения. |
| Одновременное истечение кэша | `make GOFLAGS=-mod=readonly test-stampede` | На одну волну одного ключа приходится одно чтение источника в процессе API; ошибок HTTP нет. | Ключ заполняется с обычным TTL. |
| Отмена клиентского запроса | Go-тест `TestCancellationDoesNotCancelSharedLoad` | Клиент прекращает ожидание; остальные получают результат общей загрузки. | Загрузка завершается либо истекает её deadline. |

После ручной демонстрации восстановите `db`, `mongo`, `redis`, `redis-replica` командой `docker compose up -d --wait db mongo redis redis-replica`, затем проверьте `/readyz`. Потеря Redis не отменяет подтверждённых SQL-продаж. Восстановление Hash после истечения резерва и гарантированная доставка изменений между хранилищами требуют дальнейшей реализации; см. [схему владения](../data-ownership.md) и [каталог будущих событий](../business-events.md).
