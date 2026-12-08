.PHONY: help setup env db-up db-down db-logs db-shell migrate migrate-down migrate-create migrate-version reset run build

-include .env
export

POSTGRES_HOST     ?= localhost
POSTGRES_PORT     ?= 5433
POSTGRES_DB       ?= poster
POSTGRES_USER     ?= poster
POSTGRES_SSLMODE  ?= require

ifeq ($(origin DB_URL),undefined)
DB_URL = $(if $(DATABASE_URL),$(DATABASE_URL),postgres://$(POSTGRES_USER)@$(POSTGRES_HOST):$(POSTGRES_PORT)/$(POSTGRES_DB)?sslmode=$(POSTGRES_SSLMODE))

# Recompute the default URL in recursive make after "setup" creates .env.
unexport DB_URL
endif

migrate migrate-version: export PGPASSWORD = $(POSTGRES_PASSWORD)
migrate migrate-version print-db-url: export POSTER_MIGRATION_URL = $(DB_URL)

.DEFAULT_GOAL := help

check-env:
	@if [ -z "$(DATABASE_URL)" ] && [ -z "$(POSTGRES_PASSWORD)" ]; then \
		echo "POSTGRES_PASSWORD не задан: cp .env.example .env и заполните значения"; exit 1; \
	fi

help:
	@echo "Доступные команды:"
	@echo "  make mongo-sharding-failover — отказ primary обоих шардов и полное отключение s2"
	@echo "  make setup            — первый запуск: .env, pre-commit хук, БД и миграции"
	@echo "  make env              — создать/дополнить .env из .env.example случайными паролями"
	@echo "  make ha-lab-env       — то же для scripts/ha-lab/.env"
	@echo "  make db-up            — поднять PostgreSQL в Docker"
	@echo "  make db-down          — остановить PostgreSQL"
	@echo "  make db-logs          — логи контейнера БД"
	@echo "  make db-shell         — psql внутри контейнера"
	@echo "  make migrate          — применить все миграции"
	@echo "  make migrate-create   — создать миграцию (name=...)"
	@echo "  make migrate-version  — текущая версия схемы"
	@echo "  make reset            — сбросить БД и накатить миграции заново"
	@echo "  make create-roles     — создать роли БД (app, analyst, admin)"
	@echo "  make run              — запустить приложение"
	@echo "  make build            — собрать бинарник"
	@echo "  make test-api         — проверить API на временных PostgreSQL 16 и MongoDB 7"
	@echo "  make print-db-url     — показать текущий DB_URL (без пароля)"
	@echo "  make queries          — выполнить пять бизнес-запросов из scripts/queries/"
	@echo "  make queries-check    — автоматические проверки результатов запросов"
	@echo ""
	@echo "MongoDB, документная модель (:27018):"
	@echo "  make mongo-up         — всё сразу: PG + MongoDB, seed из PG, запросы и проверки"
	@echo "  make mongo-shell      — mongosh внутри контейнера"
	@echo "  make mongo-schema     — коллекции, валидаторы \$$jsonSchema, индексы"
	@echo "  make mongo-migrate    — миграция event_pages V1 -> V2"
	@echo "  make mongo-migrate-performers-reviews — добавить schemaVersion для performers и reviews"
	@echo "  make mongo-verify     — проверка версий всех трёх коллекций"
	@echo "  make mongo-seed       — сгенерировать документы по данным PostgreSQL"
	@echo "  make mongo-queries    — демо-запросы scripts/mongo/queries/"
	@echo "  make mongo-check      — проверки модели и сверка PostgreSQL ↔ MongoDB"
	@echo "  make mongo-start      — только поднять контейнер MongoDB"
	@echo "  make report-refresh   — пересчитать материализованный отчёт MongoDB"
	@echo "  make report-rebuild   — полностью перестроить материализованный отчёт"
	@echo ""
	@echo "  make transactions     — выполнить транзакцию возврата билета из scripts/transactions/"
	@echo "  make backup           — резервная копия БД и ролей в backups/"
	@echo "  make restore          — восстановить бэкап в чистый PostgreSQL и сверить (file=...)"
	@echo "  make restore-down     — удалить экземпляр восстановления"
	@echo "  make secrets-scan     — проверить репозиторий на утёкшие секреты (gitleaks)"
	@echo ""
	@echo "HA-стенд (scripts/ha-lab, primary :55432, replica :55433):"
	@echo "  make ha-up            — поднять primary и replica, дождаться streaming"
	@echo "  make ha-status        — роли узлов и состояние репликации"
	@echo "  make ha-lsn           — LSN на узлах и отставание реплики"
	@echo "  make ha-restart       — перезапустить replica и дождаться streaming"
	@echo "  make ha-rebuild       — пересоздать replica из нового base backup"
	@echo "  make ha-test          — автотесты репликации"
	@echo "  make ha-logs          — последние логи узлов"
	@echo "  make ha-down          — остановить стенд (данные сохраняются)"
	@echo "  make ha-clean         — остановить стенд и удалить его тома"

env:
	@sh scripts/env-init.sh .env.example .env

ha-lab-env:
	@sh scripts/env-init.sh scripts/ha-lab/.env.example scripts/ha-lab/.env

setup: env
	@if command -v pre-commit >/dev/null; then pre-commit install; \
	else echo "pre-commit не установлен: pip install pre-commit && pre-commit install"; fi
	@command -v migrate >/dev/null || { echo "нужен golang-migrate: https://github.com/golang-migrate/migrate"; exit 1; }
	$(MAKE) db-up
	$(MAKE) migrate
	$(MAKE) mongo-start
	$(MAKE) mongo-schema

db-up:
	docker compose up -d --wait db

db-down:
	docker compose down

db-logs:
	docker compose logs -f db

db-shell:
	docker compose exec db psql -U $(POSTGRES_USER) -d $(POSTGRES_DB)

create-roles:
	@if [ -z "$$APP_ADMIN_PASSWORD" ] || [ -z "$$APP_USER_PASSWORD" ] || [ -z "$$ANALYST_USER_PASSWORD" ]; then \
		echo "Пароли ролей не заданы: выполните make env"; exit 1; \
	fi
	docker compose exec -T db psql -U $(POSTGRES_USER) -d $(POSTGRES_DB) \
		-v admin_pass="$$APP_ADMIN_PASSWORD" \
		-v app_pass="$$APP_USER_PASSWORD" \
		-v analyst_pass="$$ANALYST_USER_PASSWORD" \
		-v ON_ERROR_STOP=1 < scripts/security/roles.sql

migrate: check-env
	@migrate -path migrations -database "$$POSTER_MIGRATION_URL" up

migrate-create:
	@if [ -z "$(name)" ]; then echo "Использование: make migrate-create name=create_users"; exit 1; fi
	migrate create -ext sql -dir migrations -seq $(name)

migrate-version: check-env
	@migrate -path migrations -database "$$POSTER_MIGRATION_URL" version

reset:
	docker compose down -v
	$(MAKE) db-up
	$(MAKE) migrate

.PHONY: test-api
test-api: build
	python3 scripts/test-api.py

run:
	set -a && . ./.env && set +a && go run ./cmd/api

build:
	go build -o bin/api ./cmd/api

print-db-url:
	@echo "$$POSTER_MIGRATION_URL" | sed -E 's#(://[^:/]+:)[^@]+@#\1****@#'

PSQL = docker compose exec -T db psql -U $(POSTGRES_USER) -d $(POSTGRES_DB) -v ON_ERROR_STOP=1

seed:
	$(PSQL) < scripts/seed.sql

scenarios:
	@for f in scripts/scenarios/*.sql; do \
		echo "== $$f =="; \
		$(PSQL) < "$$f" || exit 1; \
	done

negatives:
	@fail=0; \
	for f in scripts/negative/*.sql; do \
		echo "== $$f =="; \
		if $(PSQL) -1 -f "/dev/stdin" < "$$f" >/dev/null 2>&1; then \
			echo "  ❌ ПРОВАЛ: не упало"; fail=1; \
		else \
			echo "  ✅ OK: ошибка получена"; \
		fi; \
	done; \
	exit $$fail

queries:
	@for f in scripts/queries/*.sql; do \
	    echo "== $$f =="; \
	    $(PSQL) < $$f; \
	done

queries-check:
	@fail=0; \
	for f in scripts/query_checks/*.sql; do \
		echo "== $$f =="; \
		if $(PSQL) -1 -f "$$f" < /dev/null >/dev/null 2>&1 || \
		   $(PSQL) -1 < "$$f" >/dev/null 2>&1; then \
			echo "  ✅ OK"; \
		else \
			echo "  ❌ ПРОВАЛ"; fail=1; \
		fi; \
	done; \
	exit $$fail

transactions:
	$(PSQL) < scripts/transactions/refund_one_ticket.sql

property-tests:
	@echo "== Property-based tests =="
	@$(PSQL) < scripts/property/schema_constraints.sql
	@echo "✅ Все property-based тесты прошли"

pgstat-reset:
	@$(PSQL) < scripts/performance/reset_stats.sql

pgstat-report:
	@$(PSQL) < scripts/performance/report.sql

pgstat-report-save:
	@mkdir -p docs/performance
	@$(PSQL) < scripts/performance/report.sql > docs/performance/pgstat-report.txt
	@echo "Отчёт сохранён: docs/performance/pgstat-report.txt"

test-all: seed scenarios negatives property-tests
	@echo "✅ Все сценарии и негативные тесты прошли"

backup:
	@sh scripts/backup/backup.sh

restore:
	@sh scripts/backup/restore.sh $(file)

restore-down:
	docker compose --profile restore rm -fsv restore

GITLEAKS_IMAGE = ghcr.io/gitleaks/gitleaks:v8.21.2

secrets-scan:
	docker run --rm -v "$(CURDIR):/repo:z" $(GITLEAKS_IMAGE) git /repo --config /repo/.gitleaks.toml --gitleaks-ignore-path /repo/.gitleaksignore --redact -v

.PHONY: seed scenarios negatives property-tests test-all check-env secrets-scan print-db-url create-roles ha-lab-env backup restore restore-down

HA = sh scripts/ha-lab/ha.sh

ha-up:
	@$(HA) up

ha-status:
	@$(HA) status

ha-lsn:
	@$(HA) lsn

ha-restart:
	@$(HA) restart

ha-rebuild:
	@$(HA) rebuild

ha-test:
	@$(HA) test

ha-logs:
	@$(HA) logs

ha-down:
	@$(HA) down

ha-clean:
	@$(HA) clean

seed-clean:
	$(PSQL) -c 'TRUNCATE tickets, orders, location_bookings, events, locations, users RESTART IDENTITY CASCADE;'

migrate-if-empty: migrate

seed-vendor:
	go mod tidy
	go mod vendor

seed-gen: seed-vendor seed-clean
	docker run --rm --network poster_default \
	  -v "$(CURDIR):/src" -w /src/scripts/seed \
	  -e POSTGRES_HOST=db -e POSTGRES_PORT=5432 \
	  -e POSTGRES_USER=$(POSTGRES_USER) -e POSTGRES_PASSWORD=$(POSTGRES_PASSWORD) \
	  -e POSTGRES_DB=$(POSTGRES_DB) -e POSTGRES_SSLMODE=require \
	  -e GOFLAGS=-mod=vendor \
	  golang:1.27 sh -c "go run generate.go -config config.json"

queries-head:
	@for f in scripts/queries/*.sql; do \
	    echo "===== $$f ====="; \
	    docker compose exec -T db psql -U $(POSTGRES_USER) -d $(POSTGRES_DB) \
       -v ON_ERROR_STOP=1 -v limit=10 -v offset=0 -P pager=off < $$f 2>&1; \
	    echo ""; \
	done

sprint_5_request_8: db-up migrate-if-empty seed-gen queries-head queries-check
	@echo "✅ Готово: БД поднята, миграции применены, seed сгенерирован, 8 запросов прогнаны."

.PHONY: ha-up ha-status ha-lsn ha-restart ha-rebuild ha-test ha-logs ha-down ha-clean seed-clean

# --- MongoDB: документная модель (Sprint 5) ---
# Учётные данные берутся из окружения контейнера, на хосте пароль в командной строке не светится.
MONGOSH = docker compose exec -T mongo sh -c '\
	mongosh --quiet \
		-u "$$MONGO_INITDB_ROOT_USERNAME" \
		-p "$$MONGO_INITDB_ROOT_PASSWORD" \
		--authenticationDatabase admin \
		"$$MONGO_INITDB_DATABASE" \
		--file "$$1" \
' sh

mongo-start:
	docker compose up -d --wait mongo

mongo-shell:
	docker compose exec mongo sh -c 'mongosh -u "$$MONGO_INITDB_ROOT_USERNAME" \
	  -p "$$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin "$$MONGO_INITDB_DATABASE"'

mongo-schema:
	$(MONGOSH) /scripts/mongo/01_schema.js
mongo-migrate:
	$(MONGOSH) /scripts/mongo/migrations/001_event_pages_v1_to_v2.js
mongo-migrate-performers-reviews:
	$(MONGOSH) /scripts/mongo/migrations/002_add_schema_version_to_performers_reviews.js
mongo-verify:
	$(MONGOSH) /scripts/mongo/migrations/001_verify.js

# Seed берёт event_id, снимок событий и покупателей из PostgreSQL (источник истины).
mongo-seed: mongo-schema
	$(PSQL) -tA < scripts/mongo/pg_export.sql | docker compose exec -T mongo sh -c 'cat > /tmp/pg_export.json'
	$(MONGOSH) /scripts/mongo/02_seed.js

mongo-queries:
	@for f in scripts/mongo/queries/*.js; do \
		echo "===== $$f ====="; \
		$(MONGOSH) "/$$f" || exit 1; \
		echo ""; \
	done

mongo-check:
	@fail=0; \
	for f in scripts/mongo/checks/*.js; do \
		echo "== $$f =="; \
		if $(MONGOSH) "/$$f"; then echo "  ✅ OK"; else echo "  ❌ ПРОВАЛ"; fail=1; fi; \
	done; \
	echo "== scripts/mongo/cross_check.sh (PostgreSQL ↔ MongoDB) =="; \
	if sh scripts/mongo/cross_check.sh; then echo "  ✅ OK"; else echo "  ❌ ПРОВАЛ"; fail=1; fi; \
	exit $$fail

mongo-up: db-up mongo-start migrate-if-empty mongo-seed mongo-queries mongo-check
	@echo "✅ Готово: PostgreSQL и MongoDB подняты, документы сгенерированы из PG, запросы и проверки прогнаны."

run-bulk: export MONGO_URI ?= mongodb://$(MONGO_USER):$(MONGO_PASSWORD)@$(MONGO_HOST):$(MONGO_PORT)/$(MONGO_DB)?authSource=admin

run-bulk: env
	@echo "🔄 Проверка и запуск MongoDB (если не запущена)..."
	@docker compose up -d --wait mongo
	@echo "✅ MongoDB готова (healthcheck пройден)."
	@echo "🚀 Запуск пакетной обработки (Bulk API)..."
	@cd cmd/bulk_test && go run .

mongo-transaction-demo:
	@bash scripts/mongo-rs/run-transaction-demo.sh $(if $(SCENARIO),$(SCENARIO),all)

mongo-transaction-server-retry:
	@bash scripts/mongo-rs/run-server-retry-demo.sh

mongo-read-preference-demo:
	@bash scripts/mongo-rs/run-read-preference-demo.sh

.PHONY: mongo-sharding-failover
mongo-sharding-failover:
	@bash scripts/mongo/sharding/failover.sh

report:seed-gen mongo-seed
	docker compose exec -T mongo sh -c 'mongosh -u "$$MONGO_INITDB_ROOT_USERNAME" -p "$$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin poster_content --file /scripts/mongo/queries/07_report_lookup_unwind.js --file /scripts/mongo/queries/08_report_facet_bucket.js'

report-refresh:
	$(MONGOSH) /scripts/mongo/queries/09_materialized_event_report.js


report-rebuild:
	$(MONGOSH) /scripts/mongo/queries/09_materialized_event_report.js

connect:
	@docker exec -it poster-mongo mongosh -u poster -p "change_me_mongo " --authenticationDatabase admin poster_content

# Запуск API с поддержкой транзакций (Replica Set + правильный authSource)
run-rs: env
	@echo "🚀 Запуск API с поддержкой Replica Set и правильным MONGO_URI..."
	@MONGO_URI="mongodb://$(MONGO_USER):$(MONGO_PASSWORD)@$(MONGO_HOST):$(MONGO_PORT)/$(MONGO_DB)?authSource=admin" go run ./cmd/api
.PHONY: mongo-sharding-failover
mongo-sharding-failover:
	@bash scripts/mongo/sharding/failover.sh

report:seed-gen mongo-seed
	docker compose exec -T mongo sh -c 'mongosh -u "$$MONGO_INITDB_ROOT_USERNAME" -p "$$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin poster_content --file /scripts/mongo/queries/07_report_lookup_unwind.js --file /scripts/mongo/queries/08_report_facet_bucket.js'

report-refresh:
	$(MONGOSH) /scripts/mongo/queries/09_materialized_event_report.js

report-rebuild:
	$(MONGOSH) /scripts/mongo/queries/09_materialized_event_report.js

connect:
	@docker exec -it poster-mongo mongosh -u poster -p "change_me_mongo" --authenticationDatabase admin poster_content

# Запуск API с поддержкой транзакций (Replica Set + правильный authSource)
run-rs: env
	@echo "🚀 Запуск API с поддержкой Replica Set и правильным MONGO_URI..."
	@MONGO_URI="mongodb://$(MONGO_USER):$(MONGO_PASSWORD)@$(MONGO_HOST):$(MONGO_PORT)/$(MONGO_DB)?authSource=admin" go run ./cmd/api

.PHONY: mongo-up mongo-start mongo-shell mongo-schema mongo-seed mongo-migrate mongo-migrate-performers-reviews mongo-verify mongo-check mongo-transaction-demo mongo-transaction-server-retry mongo-read-preference-demo report-refresh report-rebuild test-redis-restart
test-redis-restart:
	@echo "Запуск проверки персистентности Redis..."
	@./scripts/test-redis-persistence.sh

.PHONY: test-integration
test-integration: ## Все интеграционные тесты (PostgreSQL + MongoDB + Redis)
	go test -v ./internal/api -run "Test(AuthAndEventCRUD|AtomicReservationFlow)"

.PHONY: test-integration-count
test-integration-count: ## Проверка изоляции (двойной прогон)
	go test -v ./internal/api -run "Test(AuthAndEventCRUD|AtomicReservationFlow)" -count=2

.PHONY: mongo-up mongo-start mongo-shell mongo-schema mongo-seed mongo-migrate mongo-migrate-performers-reviews mongo-verify mongo-check mongo-transaction-demo mongo-transaction-server-retry mongo-read-preference-demo report-refresh report-rebuild

.PHONY: cache-lab-setup cache-lab-check cache-lab-down cache-lab-benchmark

cache-lab-setup:
	@echo "== Запуск MongoDB, Redis и PostgreSQL =="
	docker compose up -d --wait db mongo redis

	@echo "== Инициализация Replica Set =="
	$(MONGOSH) /scripts/mongo/cache_lab_init_rs.js

	@echo "== Ожидание PRIMARY =="
	@attempt=0; \
	until docker compose exec -T mongo sh -c 'mongosh --quiet -u "$$MONGO_INITDB_ROOT_USERNAME" -p "$$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin "$$MONGO_INITDB_DATABASE" --eval "quit(db.hello().isWritablePrimary ? 0 : 1)"' >/dev/null 2>&1; do \
		attempt=$$((attempt+1)); \
		if [ $$attempt -ge 60 ]; then echo "MongoDB не перешла в PRIMARY"; exit 1; fi; \
		sleep 1; \
	done

	@echo "== Подготовка схемы =="
	$(MAKE) mongo-schema

	@echo "== Проверка данных перед seed =="
	@state="$$($(MONGOSH) /scripts/mongo/cache_lab_seed_guard.js | tail -n 1)"; \
	case "$$state" in \
		CACHE_LAB_SEED_STATE=EMPTY) \
			echo "Коллекции пустые — запускаем seed"; \
			$(MAKE) mongo-seed ;; \
		CACHE_LAB_SEED_STATE=READY) \
			echo "Данные уже существуют — seed пропускаем" ;; \
		*) \
			echo "Неполное состояние MongoDB. Автоматический seed отменён"; \
			exit 1 ;; \
	esac

	@echo "== Формирование материализованного отчёта =="
	$(MAKE) report-refresh

	@echo "== Проверка окружения =="
	$(MAKE) cache-lab-check

cache-lab-check:
	@echo "== Redis =="
	@docker compose exec -T redis redis-cli ping | grep -qx PONG
	@echo "Redis: PONG"
	@echo "== MongoDB и материализованный отчёт =="
	$(MONGOSH) /scripts/mongo/cache_lab_verify.js

cache-lab-down:
	docker compose stop mongo redis db
	
cache-lab-benchmark:
	bash scripts/cache/benchmark.sh