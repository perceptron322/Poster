package api

import (
	"bytes"
	"context"
	"database/sql"
	"database/sql/driver"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"math"
	"mime"
	"net"
	"net/http"
	"reflect"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/lib/pq"
	"github.com/perceptron322/poster/docs"
	"github.com/perceptron322/poster/internal/cacheload"
	"github.com/perceptron322/poster/internal/observability"
	"github.com/redis/go-redis/v9"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

// CustomBloomFilter — наша собственная, кросс-языковая реализация
type CustomBloomFilter struct {
	bits []byte
	m    uint
	k    uint
}

func NewCustomBloomFilter(expectedItems uint, fpRate float64) *CustomBloomFilter {
	m := uint(math.Ceil(-1 * float64(expectedItems) * math.Log(fpRate) / math.Pow(math.Log(2), 2)))
	k := uint(math.Ceil(math.Log(2) * float64(m) / float64(expectedItems)))
	if m == 0 {
		m = 1
	}
	if k == 0 {
		k = 1
	}

	return &CustomBloomFilter{
		bits: make([]byte, (m+7)/8),
		m:    m,
		k:    k,
	}
}
func (f *CustomBloomFilter) Test(str string) bool {
	h1 := hash1(str)
	h2 := hash2(str)
	for i := uint(0); i < f.k; i++ {
		pos := (h1 + uint32(i)*h2) % uint32(f.m)
		byteIndex := pos / 8
		bitIndex := pos % 8
		if f.bits[byteIndex]&(1<<bitIndex) == 0 {
			return false
		}
	}
	return true
}

func hash1(str string) uint32 {
	var hash uint32 = 0x811c9dc5
	for i := 0; i < len(str); i++ {
		hash ^= uint32(str[i])
		hash *= 0x01000193
	}
	return hash
}

func hash2(str string) uint32 {
	var hash uint32 = 5381
	for i := 0; i < len(str); i++ {
		hash = ((hash << 5) + hash) + uint32(str[i])
	}
	return hash
}

func (f *CustomBloomFilter) Add(str string) {
	h1 := hash1(str)
	h2 := hash2(str)
	for i := uint(0); i < f.k; i++ {
		pos := (h1 + uint32(i)*h2) % uint32(f.m)
		byteIndex := pos / 8
		bitIndex := pos % 8
		f.bits[byteIndex] |= (1 << bitIndex)
	}
}

func (f *CustomBloomFilter) ToBase64() string {
	return base64.StdEncoding.EncodeToString(f.bits)
}

type server struct {
	cacheLoads   cacheload.Group
	db           *sql.DB
	content      *mongo.Database
	cache        *redis.Client
	cacheReplica *redis.Client
	secureCookie bool
	emailBloom   *CustomBloomFilter // 🔥 Используем нашу реализацию
	titleBloom   *CustomBloomFilter
}

type request struct {
	*http.Request
	writer http.ResponseWriter
	user   user
	id     int
}

type handler func(request) (any, error)

func New(db *sql.DB, content *mongo.Database, cache *redis.Client, secureCookie bool, replicas ...*redis.Client) http.Handler {
	s := server{
		db:           db,
		content:      content,
		cache:        cache,
		secureCookie: secureCookie,
		emailBloom:   NewCustomBloomFilter(100000, 0.01),
		titleBloom:   NewCustomBloomFilter(50000, 0.01),
	}

	if len(replicas) > 0 {
		s.cacheReplica = replicas[0]
	}

	s.loadExistingEmailsToBloom()
	s.loadExistingTitlesToBloom()

	mux := http.NewServeMux()
	docs.Register(mux)

	route := func(pattern, role string, status int, fn handler) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, req *http.Request) {
			r := request{Request: req, writer: w}
			w.Header().Set("Cache-Control", "no-store")
			if role != "" {
				u, err := s.currentUser(r)
				if err != nil {
					writeRequestError(req.Context(), w, err)
					return
				}
				if role == "organizer" && u.Role != role {
					writeRequestError(req.Context(), w, forbidden)
					return
				}
				r.user = u
			}
			if raw := req.PathValue("id"); raw != "" {
				var err error
				r.id, err = positiveID(raw)
				if err != nil {
					writeRequestError(req.Context(), w, err)
					return
				}
			}
			value, err := fn(r)
			if err != nil {
				writeRequestError(req.Context(), w, err)
				return
			}
			if status == http.StatusNoContent {
				w.WriteHeader(status)
				return
			}
			writeJSON(w, status, value)
		})
	}
	route("GET /readyz", "", 200, s.ready)
	const base = "/api/v1"
	route("POST "+base+"/auth/register", "", 201, s.register)
	route("POST "+base+"/auth/login", "", 200, s.login)
	route("POST "+base+"/auth/logout", "user", 204, s.logout)
	route("GET "+base+"/me", "user", 200, func(r request) (any, error) { return r.user, nil })
	route("GET "+base+"/locations", "", 200, s.locations)
	route("GET "+base+"/locations/{id}/bookings", "", 200, s.bookings)
	route("GET "+base+"/events", "", 200, s.catalog)
	route("GET "+base+"/events/popular", "", 200, s.popularEvents)
	route("GET "+base+"/events/title-bloom", "", 200, s.titleBloomFilter)
	route("GET "+base+"/reports/events", "", 200, s.cachedEventReport)
	route("GET "+base+"/events/{id}", "", 200, s.publicEvent)
	route("GET "+base+"/me/events", "organizer", 200, s.myEvents)
	route("POST "+base+"/events", "organizer", 201, s.createEvent)
	route("PATCH "+base+"/events/{id}", "organizer", 200, s.editEvent)
	route("POST "+base+"/events/{id}/cancel", "organizer", 200, s.cancelEvent)
	route("POST "+base+"/orders", "user", 201, s.purchase)
	route("POST "+base+"/events/{id}/reservations", "user", 201, s.reserveTicket)
	route("DELETE "+base+"/events/{id}/reservations", "user", 204, s.releaseTicket)
	route("GET "+base+"/me/orders", "user", 200, s.orders)
	route("GET "+base+"/me/orders/{id}", "user", 200, s.myOrder)
	route("POST "+base+"/me/orders/{id}/refunds", "user", 200, s.refund)
	route("GET "+base+"/performers", "", 200, s.performers)
	route("GET "+base+"/events/{id}/page", "", 200, s.eventPage)
	route("PUT "+base+"/events/{id}/page", "organizer", 200, s.savePage)
	route("GET "+base+"/events/{id}/reviews", "", 200, s.reviews)
	route("POST "+base+"/events/{id}/reviews", "user", 201, s.addReview)
	route("GET "+base+"/auth/email-bloom", "", 200, s.emailBloomFilter)
	route("POST "+base+"/events/{id}/reviews/bulk", "user", 200, s.addReviewsBulk)

	protection := http.NewCrossOriginProtection()
	protection.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) { writeRequestError(req.Context(), w, forbidden) }))
	return observability.HTTP(protection.Handler(mux))
}

func (s *server) loadExistingEmailsToBloom() {
	rows, err := s.db.QueryContext(context.Background(), "SELECT lower(email) FROM users")
	if err != nil {
		slog.Warn("bloom_load_error", "field", "email", "error_type", observability.ErrorType(err))
		return
	}
	defer rows.Close()

	count := 0
	for rows.Next() {
		var email string
		if err := rows.Scan(&email); err == nil {
			s.emailBloom.Add(strings.TrimSpace(email))
			count++
		}
	}
	slog.Info("bloom_loaded", "field", "email", "count", count)
}

func (s *server) loadExistingTitlesToBloom() {
	rows, err := s.db.QueryContext(context.Background(),
		"SELECT title FROM events WHERE status <> 'cancelled'")
	if err != nil {
		slog.Warn("bloom_load_error", "field", "title", "error_type", observability.ErrorType(err))
		return
	}
	defer rows.Close()

	count := 0
	for rows.Next() {
		var title string
		if err := rows.Scan(&title); err == nil {
			s.titleBloom.Add(normalizeTitle(title))
			count++
		}
	}
	slog.Info("bloom_loaded", "field", "title", "count", count)
}

func normalizeTitle(s string) string {
	s = strings.TrimSpace(s)
	s = strings.ToLower(s)
	// Убираем множественные пробелы
	s = strings.Join(strings.Fields(s), " ")
	return s
}

func (s *server) titleBloomFilter(r request) (any, error) {
	return map[string]any{
		"num_bits":    s.titleBloom.m,
		"num_hashes":  s.titleBloom.k,
		"bits_base64": s.titleBloom.ToBase64(),
	}, nil
}

func (s *server) emailBloomFilter(r request) (any, error) {
	return map[string]any{
		"num_bits":    s.emailBloom.m,
		"num_hashes":  s.emailBloom.k,
		"bits_base64": s.emailBloom.ToBase64(),
	}, nil
}

type problem struct {
	status  int
	Code    string `json:"code"`
	Message string `json:"message"`
}

func (e *problem) Error() string { return e.Message }
func invalid(msg string) error   { return &problem{400, "invalid_request", msg} }
func conflict(msg string) error  { return &problem{409, "conflict", msg} }

func storeUnavailable(err error) bool {
	if errors.Is(err, driver.ErrBadConn) || errors.Is(err, context.DeadlineExceeded) {
		return true
	}
	var networkErr net.Error
	return errors.As(err, &networkErr)
}

var (
	unauthorized = &problem{401, "unauthorized", "Требуется вход в систему"}
	forbidden    = &problem{403, "forbidden", "Недостаточно прав"}
	missing      = &problem{404, "not_found", "Объект не найден"}
	// ❌ mongoUnavailable УДАЛЕН ОТСЮДА, так как он уже объявлен в content.go
)

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		slog.Warn("http_write_error", "correlation_id", w.Header().Get(observability.CorrelationHeader), "error_type", observability.ErrorType(err))
	}
}

func writeError(w http.ResponseWriter, err error) {
	writeRequestError(context.Background(), w, err)
}

func writeRequestError(ctx context.Context, w http.ResponseWriter, err error) {
	var p *problem
	var pg *pq.Error
	switch {
	case errors.As(err, &p):
	case errors.Is(err, sql.ErrNoRows):
		p = missing
	case storeUnavailable(err):
		p = &problem{503, "unavailable", "Хранилище временно недоступно"}
	case errors.As(err, &pg):
		switch pg.Code {
		case "23P01":
			p = &problem{409, "booking_conflict", "Площадка занята в выбранное время"}
		case "23505":
			p = &problem{409, "conflict", "Запись уже существует"}
		case "23503":
			p = &problem{400, "invalid_reference", "Связанный объект не существует"}
		case "22021", "22008", "22003", "23514", "22001":
			p = &problem{400, "invalid_request", "Недопустимое значение поля"}
		}
	default:
	}
	if p == nil {
		p = &problem{500, "internal_error", "Внутренняя ошибка сервера"}
	}
	attrs := []any{"status", p.status, "code", p.Code, "error_type", observability.ErrorType(err)}
	if pg != nil {
		attrs = append(attrs, "sqlstate", string(pg.Code))
	}
	observability.Logger(ctx).Warn("request_error", attrs...)
	writeJSON(w, p.status, p)
}

func decode(r request, dst any) error {
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" {
		return &problem{415, "unsupported_media_type", "Требуется application/json"}
	}
	body, err := io.ReadAll(http.MaxBytesReader(r.writer, r.Body, 1<<20))
	if err != nil {
		var limit *http.MaxBytesError
		if errors.As(err, &limit) {
			return &problem{413, "body_too_large", "Слишком большой запрос"}
		}
		return invalid("Ошибка чтения запроса")
	}
	var fields map[string]json.RawMessage
	if !utf8.Valid(body) || json.Unmarshal(body, &fields) != nil || len(fields) == 0 {
		return invalid("Ожидается непустой объект JSON")
	}
	typ := reflect.TypeOf(dst).Elem()
	for i := 0; i < typ.NumField(); i++ {
		key := typ.Field(i).Tag.Get("json")
		if string(fields[key]) == "null" {
			return invalid("Поля не могут быть null")
		}
		delete(fields, key)
	}
	if len(fields) != 0 {
		return invalid("Неизвестное поле")
	}
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(dst); err != nil {
		return invalid("Неизвестное поле или неверный тип значения")
	}
	return nil
}

func positiveID(raw string) (int, error) {
	n, err := strconv.ParseInt(raw, 10, 32)
	if err != nil || n < 1 {
		return 0, invalid("Некорректный идентификатор")
	}
	return int(n), nil
}

func validText(v string, max int) bool {
	return strings.TrimSpace(v) != "" && !strings.ContainsRune(v, 0) && utf8.RuneCountInString(v) <= max
}

func pagination(r request) (int, int, error) {
	q := r.URL.Query()
	limit, offset := int64(20), int64(0)
	var err error
	if q.Has("limit") {
		limit, err = strconv.ParseInt(q.Get("limit"), 10, 32)
		if err != nil || limit < 1 || limit > 100 {
			return 0, 0, invalid("limit должен быть от 1 до 100")
		}
	}
	if q.Has("offset") {
		offset, err = strconv.ParseInt(q.Get("offset"), 10, 32)
		if err != nil || offset < 0 {
			return 0, 0, invalid("offset должен быть неотрицательным")
		}
	}
	return int(limit), int(offset), nil
}

func period(r request) (*time.Time, *time.Time, error) {
	q := r.URL.Query()
	parse := func(key string) (*time.Time, error) {
		if !q.Has(key) {
			return nil, nil
		}
		t, err := time.Parse(time.RFC3339Nano, q.Get(key))
		if err != nil {
			return nil, invalid("Для " + key + " требуется дата и время RFC 3339")
		}
		return &t, nil
	}
	from, err := parse("from")
	if err != nil {
		return nil, nil, err
	}
	to, err := parse("to")
	if err != nil {
		return nil, nil, err
	}
	if from != nil && to != nil && !from.Before(*to) {
		return nil, nil, invalid("from должно предшествовать to")
	}
	return from, to, nil
}

func (s *server) ready(r request) (any, error) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if err := s.db.PingContext(ctx); err != nil {
		return nil, &problem{503, "unavailable", "PostgreSQL недоступен"}
	}
	if err := s.content.Client().Ping(ctx, nil); err != nil {
		observability.Logger(ctx).Warn("readiness_error", "store", "mongodb", "error_type", observability.ErrorType(err))
		return nil, mongoUnavailable
	}
	if err := s.cache.Ping(ctx).Err(); err != nil {
		return nil, &problem{503, "unavailable", "Redis недоступен"}
	}
	return map[string]string{"status": "ok"}, nil
}

type reader interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}
type scanner interface{ Scan(...any) error }

func transaction[T any](ctx context.Context, db *sql.DB, fn func(*sql.Tx) (T, error)) (T, error) {
	var zero T
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return zero, err
	}
	defer tx.Rollback()
	v, err := fn(tx)
	if err != nil {
		return zero, err
	}
	if err := tx.Commit(); err != nil {
		return zero, err
	}
	return v, nil
}

func collect[T any](rows *sql.Rows, read func(scanner) (T, error)) ([]T, error) {
	defer rows.Close()
	items := make([]T, 0)
	for rows.Next() {
		v, err := read(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, v)
	}
	return items, rows.Err()
}
