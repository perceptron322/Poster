package api

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/joho/godotenv"
	"github.com/perceptron322/poster/internal/config"
	"github.com/perceptron322/poster/internal/database"
	"github.com/redis/go-redis/v9"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

// TestMain загружает переменные окружения перед запуском всех тестов.
// Путь "../../.env" — от internal/api до корня проекта.
func TestMain(m *testing.M) {
	_ = godotenv.Load("../../.env")
	os.Exit(m.Run())
}

// testEnv хранит зависимости для интеграционных тестов
type testEnv struct {
	db    *sql.DB
	mongo *mongo.Database
	cache *redis.Client
}

// setupTestEnv инициализирует реальные подключения и возвращает функцию очистки
func setupTestEnv(t *testing.T) (*testEnv, func()) {
	t.Helper()
	cfg, err := config.Load()
	if err != nil {
		t.Fatalf("config load: %v", err)
	}

	db, err := database.Open(cfg.DatabaseURL)
	if err != nil {
		t.Fatalf("postgres connect: %v", err)
	}

	mongoClient, err := mongo.Connect(options.Client().ApplyURI(cfg.MongoURI))
	if err != nil {
		db.Close()
		t.Fatalf("mongo connect: %v", err)
	}

	redisOptions, err := redis.ParseURL(cfg.RedisURL)
	if err != nil {
		db.Close()
		_ = mongoClient.Disconnect(context.Background())
		t.Fatalf("redis url parse: %v", err)
	}
	cache := redis.NewClient(redisOptions)

	env := &testEnv{db: db, mongo: mongoClient.Database(cfg.MongoDB), cache: cache}

	cleanup := func() {
		_ = cache.Close()
		_ = mongoClient.Disconnect(context.Background())
		_ = db.Close()
	}

	return env, cleanup
}

// createTestUserAndCookies регистрирует пользователя и возвращает его email и куки
func createTestUserAndCookies(t *testing.T, server *httptest.Server, client *http.Client) (string, []*http.Cookie) {
	t.Helper()
	email := fmt.Sprintf("test-int-%d@example.com", time.Now().UnixNano())
	regBody := fmt.Sprintf(`{"name":"Тест","email":%q,"password":"SecurePass123"}`, email)

	req, _ := http.NewRequest(http.MethodPost, server.URL+"/api/v1/auth/register", bytes.NewBufferString(regBody))
	req.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("register request failed: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("register status: got %d, want %d", resp.StatusCode, http.StatusCreated)
	}

	return email, resp.Cookies()
}

// =============================================================================
// ТЕСТ 1: Базовый HTTP-сценарий (Авторизация и создание мероприятия)
// =============================================================================
func TestAuthAndEventCRUD(t *testing.T) {
	env, cleanup := setupTestEnv(t)
	defer cleanup()

	handler := New(env.db, env.mongo, env.cache, false)
	server := httptest.NewServer(handler)
	defer server.Close()

	client := &http.Client{}
	email, cookies := createTestUserAndCookies(t, server, client)

	if _, err := env.db.ExecContext(context.Background(), "UPDATE users SET role='organizer' WHERE email=$1", email); err != nil {
		t.Fatalf("update role: %v", err)
	}

	var locID int
	if err := env.db.QueryRowContext(context.Background(), "SELECT location_id FROM locations LIMIT 1").Scan(&locID); err != nil {
		t.Fatalf("get location: %v", err)
	}

	uniq := time.Now().UnixNano()
	startsAt := time.Now().Add(time.Duration(30*24+int(uniq%10000)) * time.Hour).UTC().Format(time.RFC3339)
	eventBody := fmt.Sprintf(`{
		"title":"Тестовое событие %d","description":"Проверка CRUD",
		"cover":"https://example.com/img.jpg","starts_at":%q,
		"duration_minutes":60,"type":"concert","ticket_price":"500.00","location_id":%d
	}`, uniq, startsAt, locID)

	req, _ := http.NewRequest(http.MethodPost, server.URL+"/api/v1/events", bytes.NewBufferString(eventBody))
	req.Header.Set("Content-Type", "application/json")
	for _, c := range cookies {
		req.AddCookie(c)
	}

	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("create event request: %v", err)
	}
	defer resp.Body.Close()

	var eventResp struct {
		ID int `json:"id"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&eventResp)

	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("create event status: got %d, want %d", resp.StatusCode, http.StatusCreated)
	}
	if eventResp.ID == 0 {
		t.Fatal("event ID is zero")
	}

	// Очистка созданного event и связанных данных (порядок: tickets → orders → events)
	defer func() {
		ctx := context.Background()
		_, _ = env.db.ExecContext(ctx, "DELETE FROM tickets WHERE order_id IN (SELECT order_id FROM orders WHERE event_id = $1)", eventResp.ID)
		_, _ = env.db.ExecContext(ctx, "DELETE FROM orders WHERE event_id = $1", eventResp.ID)
		_, _ = env.db.ExecContext(ctx, "DELETE FROM events WHERE event_id = $1", eventResp.ID)
	}()

	t.Logf("✅ Мероприятие создано: id=%d", eventResp.ID)
}

// =============================================================================
// ТЕСТ 2: Атомарное резервирование (Основной сценарий Redis)
// =============================================================================
func TestAtomicReservationFlow(t *testing.T) {
	env, cleanup := setupTestEnv(t)
	defer cleanup()

	handler := New(env.db, env.mongo, env.cache, false)
	server := httptest.NewServer(handler)
	defer server.Close()

	client := &http.Client{}
	email, cookies := createTestUserAndCookies(t, server, client)

	if _, err := env.db.ExecContext(context.Background(), "UPDATE users SET role='organizer' WHERE email=$1", email); err != nil {
		t.Fatalf("update role: %v", err)
	}

	var locID int
	if err := env.db.QueryRowContext(context.Background(), "SELECT location_id FROM locations LIMIT 1").Scan(&locID); err != nil {
		t.Fatalf("get location: %v", err)
	}

	uniq := time.Now().UnixNano()
	startsAt := time.Now().Add(time.Duration(30*24+int(uniq%10000)) * time.Hour).UTC().Format(time.RFC3339)
	eventBody := fmt.Sprintf(`{
		"title":"Тест Резерва %d","description":"Описание",
		"cover":"https://ex.com/1.jpg","starts_at":%q,
		"duration_minutes":60,"type":"concert","ticket_price":"100.00","location_id":%d
	}`, uniq, startsAt, locID)

	req, _ := http.NewRequest(http.MethodPost, server.URL+"/api/v1/events", bytes.NewBufferString(eventBody))
	req.Header.Set("Content-Type", "application/json")
	for _, c := range cookies {
		req.AddCookie(c)
	}

	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("create event: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusCreated {
		body, _ := json.Marshal(resp.Status)
		t.Fatalf("create event status: got %d (%s), want %d", resp.StatusCode, body, http.StatusCreated)
	}

	var eventResp struct {
		ID int `json:"id"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&eventResp); err != nil {
		t.Fatalf("decode event: %v", err)
	}
	eventID := eventResp.ID
	if eventID == 0 {
		t.Fatal("event ID is zero")
	}

	stockKey := fmt.Sprintf("poster:stock:event:%d", eventID)
	resPattern := fmt.Sprintf("poster:reservation:event:%d:*", eventID)

	// Очистка после теста: tickets → orders → events + точечная очистка Redis
	defer func() {
		ctx := context.Background()
		_, _ = env.db.ExecContext(ctx, "DELETE FROM tickets WHERE order_id IN (SELECT order_id FROM orders WHERE event_id = $1)", eventID)
		_, _ = env.db.ExecContext(ctx, "DELETE FROM orders WHERE event_id = $1", eventID)
		_, _ = env.db.ExecContext(ctx, "DELETE FROM events WHERE event_id = $1", eventID)

		_ = env.cache.Del(ctx, stockKey).Err()
		iter := env.cache.Scan(ctx, 0, resPattern, 100).Iterator()
		for iter.Next(ctx) {
			_ = env.cache.Del(ctx, iter.Val()).Err()
		}
	}()

	ctx := context.Background()

	// ШАГ 1: инициализация стока
	if err := env.cache.HSet(ctx, stockKey, "available", 1).Err(); err != nil {
		t.Fatalf("hset stock: %v", err)
	}

	// ШАГ 2: успешное резервирование (201)
	reqReserve, _ := http.NewRequest(http.MethodPost, fmt.Sprintf("%s/api/v1/events/%d/reservations", server.URL, eventID), bytes.NewBufferString("{}"))
	reqReserve.Header.Set("Content-Type", "application/json")
	for _, c := range cookies {
		reqReserve.AddCookie(c)
	}

	respReserve, err := client.Do(reqReserve)
	if err != nil {
		t.Fatalf("reserve request: %v", err)
	}
	if respReserve.StatusCode != http.StatusCreated {
		body, _ := json.Marshal(respReserve.Status)
		respReserve.Body.Close()
		t.Fatalf("reserve status: got %d (%s), want %d", respReserve.StatusCode, body, http.StatusCreated)
	}
	var reserveResp struct {
		ReservationID string `json:"reservation_id"`
	}
	if err := json.NewDecoder(respReserve.Body).Decode(&reserveResp); err != nil {
		respReserve.Body.Close()
		t.Fatalf("decode reserve: %v", err)
	}
	respReserve.Body.Close()

	if stock, _ := env.cache.HGet(ctx, stockKey, "available").Int(); stock != 0 {
		t.Errorf("stock after reserve = %d, want 0", stock)
	}

	// ШАГ 3: повторный резерв — НОВЫЙ запрос (не переиспользуем reqReserve)
	reqDup, _ := http.NewRequest(http.MethodPost, fmt.Sprintf("%s/api/v1/events/%d/reservations", server.URL, eventID), bytes.NewBufferString("{}"))
	reqDup.Header.Set("Content-Type", "application/json")
	for _, c := range cookies {
		reqDup.AddCookie(c)
	}

	respDup, err := client.Do(reqDup)
	if err != nil {
		t.Fatalf("dup reserve: %v", err)
	}
	if respDup.StatusCode != http.StatusConflict {
		body, _ := json.Marshal(respDup.Status)
		respDup.Body.Close()
		t.Errorf("dup reserve status: got %d (%s), want %d", respDup.StatusCode, body, http.StatusConflict)
	} else {
		respDup.Body.Close()
	}

	// ШАГ 4: освобождение резерва (204)
	reqRelease, _ := http.NewRequest(http.MethodDelete,
		fmt.Sprintf("%s/api/v1/events/%d/reservations?reservation_id=%s", server.URL, eventID, reserveResp.ReservationID), nil)
	for _, c := range cookies {
		reqRelease.AddCookie(c)
	}

	respRel, err := client.Do(reqRelease)
	if err != nil {
		t.Fatalf("release: %v", err)
	}
	if respRel.StatusCode != http.StatusNoContent {
		body, _ := json.Marshal(respRel.Status)
		respRel.Body.Close()
		t.Errorf("release status: got %d (%s), want %d", respRel.StatusCode, body, http.StatusNoContent)
	} else {
		respRel.Body.Close()
	}

	// ШАГ 5: сток восстановлен
	if stock, _ := env.cache.HGet(ctx, stockKey, "available").Int(); stock != 1 {
		t.Errorf("stock after release = %d, want 1", stock)
	}

	t.Log("✅ Все интеграционные сценарии резервирования успешно пройдены!")
}
