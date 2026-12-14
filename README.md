# [Спринт 1](docs/sprint-01.md)

# [Спринт 2](docs/sprint-02.md)

# [Спринт 3](docs/sprint-03.md)

# [Спринт 4](docs/sprint-04.md)

# [Спринт 5](docs/sprint-05.md)

# [Спринт 6](docs/sprint-06.md)

# [Спринт 7](docs/sprint-07.md)

# [Спринт 8](docs/sprint_08.md)

# [Спринт 9](docs/sprint-09.md)

# Poster

Poster — афиша мероприятий с публикацией, покупкой и возвратом билетов. Бэкенд работает на Go, PostgreSQL и MongoDB. [Спецификация OpenAPI](docs/openapi.yaml) · [Архитектура и бизнес-правила](docs/architecture.md)

## Быстрый старт

Понадобятся Docker Compose, Make и CLI golang-migrate с драйвером PostgreSQL. API и Redis Sentinel запускаются в Compose; для локальной сборки также нужен Go 1.27. Из корня проекта выполните:

```bash
make setup
make run
```

Откройте [Swagger UI](http://localhost:8081/) в браузере. Выберите операцию и нажмите **Try it out → Execute**. Для запросов к личному кабинету сначала выполните `POST /api/v1/auth/login` прямо в Swagger UI. Контракт доступен по адресу [/openapi.yaml](http://localhost:8081/openapi.yaml).

По умолчанию API слушает на порту 8081. `make setup` создаёт или дополняет локальный `.env`, поднимает PostgreSQL, одноузловой MongoDB Replica Set, Redis master/replica и три Redis Sentinel, применяет SQL-миграции и создаёт коллекции MongoDB с валидаторами и индексами. Данные не заполняются автоматически. При обновлении схемы выполните `make migrate`; для локальной сборки бинарника используйте `make build`.

Для загрузки демонстрационных площадок, пользователей, мероприятий, заказов и билетов выполните `make seed-demo`. Команда очищает связанные таблицы перед загрузкой; одинаковые `seed` и `as_of` из `scripts/seed/config.json` дают одинаковый набор записей. Меняйте `seed` в этом файле для другого варианта.

```bash
curl -sS http://localhost:8081/readyz
curl -sS 'http://localhost:8081/api/v1/events?type=concert&limit=5'
```

## MongoDB и контент

В существующем проекте выполните `make mongo-start`, затем `make mongo-schema` и запустите обновлённый API через `make run`. Инициализация схемы сохраняет документы. По умолчанию API использует базу `poster_content` на `localhost:27018`. Параметры задаются через `MONGO_HOST`, `MONGO_PORT`, `MONGO_USER`, `MONGO_PASSWORD` и `MONGO_DB`. Для внешнего сервера можно задать строку соединения `MONGO_URI`. Базу для коллекций выбирает `MONGO_DB`. Для новой внешней базы примените `scripts/mongo/01_schema.js` через mongosh в этой базе.

В разделе **Контент** в Swagger выберите `PUT /api/v1/events/{id}/page`, чтобы создать страницу своего предстоящего мероприятия. Для концерта на пустой MongoDB подойдёт следующий запрос:

```json
{"summary":"Вечер джаза","details":{"genre":"jazz","age_limit":0},"program":[],"performer_ids":[],"gallery":[]}
```

Страница доступна гостю через `GET /api/v1/events/{id}/page`, справочник исполнителей — через `GET /api/v1/performers`. После окончания мероприятия покупатель с оплаченным заказом может оставить отзыв через `POST /api/v1/events/{id}/reviews` с телом `{"rating":5,"text":"Отличный концерт"}`. Лента отзывов доступна по тому же пути методом GET.

Учебная команда `make mongo-seed` **заменяет документы во всех трёх коллекциях** демонстрационными данными на основе событий PostgreSQL. Для обычного запуска и публикации страницы достаточно `make setup`.

## Redis master и replica

Compose поднимает Redis master на `localhost:6379` и read-only replica на `localhost:6380`. Оба узла используют AOF с `appendfsync everysec` и периодические RDB snapshots. ACL-файл формируется при старте из локального `.env`: default user отключён, приложению разрешены только нужные команды и ключи, отдельная учётная запись используется для репликации. Пароли в Git не хранятся.

Три Sentinel отслеживают master и replica. Два из трёх Sentinel должны подтвердить отказ; затем они повышают replica, переподключают узлы и объявляют новый адрес master. API использует go-redis `NewFailoverClient`, который запрашивает актуальный адрес у Sentinel и переподключается после выборов. На время обнаружения и выборов отдельные запросы могут завершиться контролируемой ошибкой. Запись, ещё не реплицированная до отказа, может потеряться; подтверждённые покупки остаются в PostgreSQL. Проверить автоматическое повышение, сохранность реплицированной записи и работу API через новый master можно командой `make redis-replication-test`. Она на время приостанавливает текущий master, проверяет promotion, затем возобновляет старый узел и проверяет его возврат как replica.

API запускается в Docker-сети, чтобы использовать адреса узлов, которые Sentinel сообщает клиенту. Запускайте его через `make run`; прямой `go run ./cmd/api` использует обычное подключение по `REDIS_URL`, если Sentinel не настроен адресами, достижимыми из процесса.

## Пример покупки и возврата

Пример рассчитан на Bash, curl и jq. На чистой базе сначала загрузите учебные площадки командой `make seed`. Пример создаёт будущее мероприятие и использует идентификаторы из ответов API.

```bash
api=http://localhost:8081/api/v1
cookies=$(mktemp)
read -rsp 'Пароль для новой учётной записи (от 8 байт): ' password
echo
jq -n --arg p "$password" '{name:"Анна",email:"demo@example.org",password:$p}' |
  curl -fsS -c "$cookies" --json @- "$api/auth/register"
unset password
```

Назначьте этому пользователю роль организатора. В `make db-shell` выполните:

```sql
UPDATE users SET role = 'organizer' WHERE email = 'demo@example.org';
```

Вернитесь в тот же Bash. Организатор может купить билет и проверить свой кабинет в одной сессии:

```bash
location=$(curl -fsS "$api/locations?limit=1" | jq -er '.[0].id')
event=$(jq -n --arg at "$(date -u -d 'tomorrow 18:00' +%FT%TZ)" --argjson loc "$location" \
  '{title:"Вечер джаза",description:"Живой концерт",cover:"https://example.org/jazz.jpg",
    starts_at:$at,duration_minutes:90,type:"concert",ticket_price:"450.00",location_id:$loc}' |
  curl -fsS -b "$cookies" --json @- "$api/events" | jq -er .id)
order=$(curl -fsS -b "$cookies" -H "Idempotency-Key: demo-$event" \
  --json "$(jq -n --argjson e "$event" '{event_id:$e, quantity:2}')" "$api/orders")
order_id=$(jq -r .id <<<"$order")
curl -fsS -b "$cookies" "$api/me/orders"
jq '{ticket_ids:[.tickets[0].id]}' <<<"$order" |
  curl -fsS -b "$cookies" --json @- "$api/me/orders/$order_id/refunds"
curl -fsS -b "$cookies" -X POST "$api/events/$event/cancel"
curl -fsS -b "$cookies" -X POST "$api/auth/logout"
rm "$cookies"
```

Для браузера направляйте запросы по относительному пути `/api/v1` через тот же origin, что и интерфейс. При завершении HTTPS на обратном прокси задайте `COOKIE_SECURE=true`. Время передаётся со смещением, цены — десятичными строками.

## OpenAPI и ошибки

OpenAPI YAML доступен в [docs/openapi.yaml](docs/openapi.yaml), Swagger UI — по адресу `http://localhost:8081/`, спецификация из запущенного API — `http://localhost:8081/openapi.yaml`. Ошибки API используют единый JSON объект `{"code":"...","message":"..."}`. Ошибки запроса сейчас имеют HTTP 400; конфликты — 409, отсутствующие ресурсы — 404, авторизация — 401/403, недоступные хранилища — 503, внутренние ошибки — 500. Stack trace и тексты внутренних ошибок клиенту не отправляются.

## Проверка

```bash
GOCACHE=/tmp/poster-go-cache go test ./internal/config ./internal/api -run 'TestRedisURL|TestWriteError|TestPopularEvents|TestDecode'
make test-api
make test-integration
make test-redis-restart
make redis-replication-test
```

Для `make test-api` также нужен Python 3 и Docker. Сквозная проверка поднимает временные PostgreSQL 16, MongoDB 7, Redis master/replica и три Sentinel, прогоняет миграции на чистой и ранее заполненной схеме, запускает API и проверяет права, брони, конкурентную покупку, возвраты, контент, отзывы, чтение кэша после failover и 503 при отказе обеих Redis-нод. В конце тестовые контейнеры и сеть удаляются. `make test-integration` использует сервисы из `.env`; запускайте его только на отдельной учебной базе, так как тест создаёт и изменяет записи. Тесты Go из `internal/api` содержат интеграционные сценарии, поэтому обычный `go test ./...` также требует отдельной подготовленной среды.
