# Спринт 8 — воспроизводимый запуск, API и Redis Sentinel

## Выполнено

Работа выполнена поверх последних изменений ветки `sprint_08` (база: `6dcae8c`). Сохранены добавленные в спринте HTTP-сценарии, атомарное резервирование билетов и кэширование отчётов.

### Запуск и данные

- Добавлен единый сценарий `make setup`: создание локального `.env` со случайными паролями, запуск PostgreSQL, MongoDB Replica Set, Redis master/replica и трёх Sentinel, применение SQL-миграций и создание схемы MongoDB.
- Добавлена инициализация одноузлового MongoDB Replica Set. Для чистого окружения миграции применяются к пустой базе; повторный `make migrate` безопасен.
- Добавлена команда `make seed-demo` для загрузки площадок, пользователей, мероприятий, заказов и билетов. Она очищает связанные SQL-таблицы перед генерацией. Зафиксированные `seed` и `as_of` в `scripts/seed/config.json` дают воспроизводимый набор данных.
- Тестовые данные не загружаются автоматически при старте приложения.

### OpenAPI, входные данные и ошибки

- Спецификация содержит бизнес-операции API, включая популярные мероприятия и отчёт по мероприятиям; Swagger UI доступен через приложение.
- Сохранена строгая проверка JSON: некорректный JSON, неизвестные поля и неверные типы отклоняются до вызова обработчика. Бизнес-валидация проверяет обязательные поля, допустимые диапазоны и бизнес-ограничения.
- Ошибки возвращаются в едином формате `{"code":"...","message":"..."}`. Клиенту не отправляются внутренние тексты ошибок и stack trace. Текущий код для ошибок запроса — HTTP 400; конфликты — 409, отсутствующие ресурсы — 404, авторизация — 401/403, недоступность хранилищ — 503, внутренние ошибки — 500.
- Синхронизация MongoDB-снимка после изменения/отмены мероприятия выполняется после завершения SQL-транзакции, чтобы не открывать вложенную транзакцию на той же записи.

### Redis Sentinel и автоматическое переключение master

- Compose запускает Redis master, replica и три Sentinel. Кворум — два Sentinel. ACL для приложения, мониторинга Redis узлов и общения между Sentinel формируется из `.env`; default user отключён. Включены AOF (`appendfsync everysec`) и периодические RDB snapshots.
- API использует go-redis `NewFailoverClient`: адрес master запрашивается у Sentinel и обновляется после переключения. API запускается через Compose (`make run`), где Sentinel-объявленные адреса Redis доступны по DNS.
- `make redis-replication-test` подтверждает репликацию записью `WAIT 1`, приостанавливает ответы текущего master, проверяет автоматическое повышение replica, Sentinel discovery и HTTP-доступность API, затем возобновляет старый узел и проверяет его возврат как replica.
- Failover не устраняет окно недоступности во время выборов и не гарантирует сохранение записи, которая ещё не успела попасть на replica. Подтверждённые покупки и вместимость остаются в PostgreSQL.
- TTL удаляет ключ временного резерва, но сам по себе не восстанавливает Hash остатка билетов. Для точного восстановления остатка по истечении резерва нужна отдельная сверка с SQL/компенсация.

## Запуск с нуля

Требуются Docker Compose, Make, Go 1.27 и `golang-migrate` с PostgreSQL-драйвером. Из корня репозитория:

```bash
make setup
make run
```

`make setup` создаёт или дополняет `.env`; уже заданные значения не перезаписываются. Для проверки конфигурации сервисов можно выполнить `docker compose config -q`. API по умолчанию слушает порт `8081`.

Основные адреса:

- Swagger UI: <http://localhost:8081/>
- OpenAPI YAML через приложение: <http://localhost:8081/openapi.yaml>
- Файл спецификации: [`openapi.yaml`](openapi.yaml)
- Проверка готовности: <http://localhost:8081/readyz>

## Миграции и тестовые данные

```bash
# применить новые SQL-миграции после запуска сервисов
make migrate

# проверить текущую версию схемы
make migrate-version

# очистить связанные таблицы и загрузить демонстрационный набор (seed=42)
make seed-demo
```

`make seed-demo` удаляет связанные записи в учебной базе перед заполнением. Не запускайте её на базе, данные которой нужно сохранить. Параметры генератора находятся в `scripts/seed/config.json`.

## Проверки

```bash
# API black-box сценарии на временных PostgreSQL, MongoDB и Redis контейнерах
make test-api

# проверка Redis репликации и чтения после остановки master
make redis-replication-test

# проверка ACL и восстановления AOF после перезапуска Redis
make test-redis-restart

# изолированные unit-тесты валидации, ошибок и Redis URL
GOCACHE=/tmp/poster-go-cache go test ./internal/config ./internal/api \
  -run 'TestRedisURL|TestWriteError|TestPopularEvents|TestDecode'
```

`make test-api` использует временные контейнеры, применяет миграции на чистых базах и удаляет тестовые контейнеры после завершения. `make test-integration` и обычный `go test ./...` из `internal/api` подключаются к сервисам из `.env`, поэтому запускайте их только на отдельной учебной базе: сценарии создают и изменяют записи.

## Результаты проверок этой реализации

- `make test-api` — сквозные HTTP-сценарии запускаются на временных базах и Redis Sentinel; сценарий также проверяет кэш через API после promotion и резервный ответ при отказе обеих Redis-нод.
- `make redis-replication-test` — проверяет выборы Sentinel, обнаружение нового master приложением и восстановление прежнего узла как replica.
- `make test-redis-restart` — успешно: ACL применён, AOF восстановил ключ после перезапуска.
- Точечные Go-тесты, проверка YAML и shell-синтаксиса — успешно.
- Полные интеграционные тесты на сохранённой локальной PostgreSQL не запускались: подключение миграций получило `SSL is not enabled on the server`. Чистая база в `make test-api` успешно прошла миграции.

## Пример заполнения галерей для фронтенда

```javascript
db.event_pages.updateMany(
  {},
  [
    {
      $set: {
        gallery: [
          { $switch: {
              branches: [
                { case: { $eq: ["$event.type", "concert"] },  then: "https://ponominalu.ru/media/i/536x360/36-89-3689f2ef03b759439e924dfac311758d.jpg" },
                { case: { $eq: ["$event.type", "lecture"] },  then: "https://avatars.dzeninfra.ru/get-zen_doc/271828/pub_685ae6e43834b13f50d463cd_685aeb38590b5e03dfe17105/scale_1200" },
                { case: { $eq: ["$event.type", "theatre"] },  then: "https://cdn.culture.ru/images/313e195e-1619-5433-8ba5-e2da2290a6a5" },
                { case: { $eq: ["$event.type", "festival"] }, then: "https://avatars.mds.yandex.net/i?id=9d8d489d89e99c325e61c465fc1712f4ee0c1c6d-3980708-images-thumbs&n=13" },
              ],
              default: "https://avatars.mds.yandex.net/i?id=2d8113cffd5acf1d96e8b7154da6becc_l-5332192-images-thumbs&n=13"
          }},
          { $switch: {
              branches: [
                { case: { $eq: ["$event.type", "concert"] },  then: "https://avatars.mds.yandex.net/i?id=89f95ad1232e1031441de64a13a9031e_l-5381901-images-thumbs&n=13" },
                { case: { $eq: ["$event.type", "lecture"] },  then: "https://avatars.mds.yandex.net/i?id=bf4e4e44482b29712a4f60e5e34ac22111285d42-9705232-images-thumbs&n=13" },
                { case: { $eq: ["$event.type", "theatre"] },  then: "https://avatars.mds.yandex.net/i?id=9648b2b532bd2d9432bee68204d41651_l-5326992-images-thumbs&n=13" },
                { case: { $eq: ["$event.type", "festival"] }, then: "https://avatars.mds.yandex.net/i?id=e71df400053676c4825ca9a25f047267_l-4320611-images-thumbs&n=13" },
              ],
              default: "https://avatars.mds.yandex.net/i?id=8d0924640f09c6489e8157fa0fe5ac1d_l-5026366-images-thumbs&n=13"
          }}
        ]
      }
    }
  ]
)
```
