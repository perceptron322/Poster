#!/bin/bash
set -e

REDIS_CONTAINER="${REDIS_CONTAINER:-poster-redis}"
REDIS_USER="${REDIS_USER:-poster_app}"
# REDIS_PASS="${REDIS_PASSWORD:-PosterSecurePass2026}"
REDIS_ADMIN_USER="${REDIS_ADMIN_USER:-poster_admin}"
# REDIS_ADMIN_PASS="${REDIS_ADMIN_PASSWORD:-PosterAdminPass2026}"

REDIS_PASS="${REDIS_PASSWORD:?Set REDIS_PASSWORD in .env}"
REDIS_ADMIN_PASS="${REDIS_ADMIN_PASSWORD:?Set REDIS_ADMIN_PASSWORD in .env}"

TEST_KEY="booking:test:persistence_check"
TEST_VALUE="user_123_ticket_1"

rcli() {
    docker exec "$REDIS_CONTAINER" redis-cli \
        --user "$REDIS_USER" -a "$REDIS_PASS" --no-auth-warning "$@"
}

rcli_admin() {
    docker exec "$REDIS_CONTAINER" redis-cli \
        --user "$REDIS_ADMIN_USER" -a "$REDIS_ADMIN_PASS" --no-auth-warning "$@"
}

echo "🔍 Начало проверки персистентности Redis (AOF)..."

# 1. Контейнер запущен?
if [ "$(docker inspect -f '{{.State.Running}}' "$REDIS_CONTAINER" 2>/dev/null)" != "true" ]; then
    echo "❌ Контейнер $REDIS_CONTAINER не запущен."
    exit 1
fi

# 2. Проверка режима персистентности
echo "⚙️ Проверка режима персистентности..."
APPENDONLY=$(rcli_admin CONFIG GET appendonly | tail -1)
if [ "$APPENDONLY" != "yes" ]; then
    echo "❌ AOF не включён (appendonly=$APPENDONLY)"
    exit 1
fi
echo "✅ AOF включён (appendonly=yes)"

# 3. Проверка ACL: default отключён
echo "🔐 Проверка ACL..."
if rcli_admin ACL LIST | grep -q "user default off"; then
    echo "✅ default user отключён"
else
    echo "❌ default user НЕ отключён"
    exit 1
fi

# 4. Запись в разрешённый ключ
echo "📝 Запись тестовых данных в разрешённый ключ ($TEST_KEY)..."
rcli SET "$TEST_KEY" "$TEST_VALUE" > /dev/null

BEFORE_RESTART=$(rcli GET "$TEST_KEY")
if [ "$BEFORE_RESTART" != "$TEST_VALUE" ]; then
    echo "❌ Ошибка: ключ не записался корректно. Получено: $BEFORE_RESTART"
    exit 1
fi
echo "✅ Данные успешно записаны: $BEFORE_RESTART"

# 4a. Проверка AOF-файлов после записи (Redis 7+ хранит их в appendonlydir/)
echo "📂 Проверка AOF-файлов после записи..."
AOF_DIR=$(rcli_admin CONFIG GET dir | tail -1)
AOF_NAME=$(rcli_admin CONFIG GET appendfilename | tail -1)
echo "   dir=$AOF_DIR, appendfilename=$AOF_NAME"

if docker exec "$REDIS_CONTAINER" sh -c "
    ls ${AOF_DIR}/${AOF_NAME}* >/dev/null 2>&1 ||
    ls ${AOF_DIR}/appendonlydir/* >/dev/null 2>&1
"; then
    echo "✅ AOF-файлы присутствуют:"
    docker exec "$REDIS_CONTAINER" sh -c "
        ls -la ${AOF_DIR}/${AOF_NAME}* 2>/dev/null
        ls -la ${AOF_DIR}/appendonlydir/ 2>/dev/null
    "
else
    echo "❌ AOF-файлы не найдены в ${AOF_DIR}"
    exit 1
fi

# 5. Запись в запрещённый ключ
if rcli SET other:key 1 2>&1 | grep -q NOPERM; then
    echo "✅ ACL: запись в other:* запрещена"
else
    echo "❌ ACL: запись в other:* НЕ запрещена"
    exit 1
fi

# 6. FLUSHALL запрещён
if rcli FLUSHALL 2>&1 | grep -q NOPERM; then
    echo "✅ ACL: FLUSHALL запрещён"
else
    echo "❌ ACL: FLUSHALL НЕ запрещён"
    exit 1
fi

# 7. Перезапуск
echo "🔄 Перезапуск контейнера Redis..."
docker restart "$REDIS_CONTAINER"

# 8. Ожидание healthy
echo "⏳ Ожидание восстановления Redis (healthcheck)..."
ATTEMPTS=0
MAX_ATTEMPTS=30
STATUS="unknown"
while [ "$ATTEMPTS" -lt "$MAX_ATTEMPTS" ]; do
    STATUS=$(docker inspect -f '{{.State.Health.Status}}' "$REDIS_CONTAINER" 2>/dev/null || echo "unknown")
    if [ "$STATUS" == "healthy" ]; then
        echo "✅ Redis снова здоров!"
        break
    fi
    sleep 1
    ATTEMPTS=$((ATTEMPTS+1))
done

if [ "$ATTEMPTS" -eq "$MAX_ATTEMPTS" ]; then
    echo "❌ Redis не восстановился после перезапуска (status=$STATUS)."
    exit 1
fi

# 9. Проверка данных после перезапуска
echo "🔎 Проверка сохранения данных после перезапуска..."
AFTER_RESTART=$(rcli GET "$TEST_KEY")

if [ "$AFTER_RESTART" != "$TEST_VALUE" ]; then
    echo "❌ ПРОВАЛ! Данные потеряны после перезапуска. Получено: $AFTER_RESTART"
    exit 1
fi

echo "🎉 УСПЕХ! Данные успешно восстановлены из AOF после перезапуска."
echo "📌 Задание 'проверить поведение после перезапуска Redis' выполнено."

# 10. Очистка
rcli DEL "$TEST_KEY" > /dev/null
echo "🧹 Тестовый ключ удалён."