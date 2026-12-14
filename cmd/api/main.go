package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/perceptron322/poster/internal/api"
	"github.com/perceptron322/poster/internal/config"
	"github.com/perceptron322/poster/internal/database"
	"github.com/perceptron322/poster/internal/observability"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promhttp"
	"github.com/redis/go-redis/v9"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

// Глобальная метрика-гистограмма для HTTP запросов
var httpRequestDuration = prometheus.NewHistogramVec(
	prometheus.HistogramOpts{
		Name:    "http_request_duration_seconds",
		Help:    "Duration of HTTP requests in seconds",
		Buckets: []float64{0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5},
	},
	[]string{"method", "endpoint", "status"},
)

func init() {
	// Регистрируем метрику в Prometheus
	prometheus.MustRegister(httpRequestDuration)
}

// responseWriter обертка для перехвата статус-кода
type responseWriter struct {
	http.ResponseWriter
	status int
}

func (rw *responseWriter) WriteHeader(code int) {
	rw.status = code
	rw.ResponseWriter.WriteHeader(code)
}

// metricsMiddleware замеряет время и параметры запроса
func metricsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		wrapped := &responseWriter{ResponseWriter: w, status: http.StatusOK}

		next.ServeHTTP(wrapped, r)

		duration := time.Since(start).Seconds()
		// Группируем по методу, пути и статусу ответа
		httpRequestDuration.WithLabelValues(r.Method, r.URL.Path, strconv.Itoa(wrapped.status)).Observe(duration)
	})
}

func main() {
	observability.Configure(os.Stdout)
	redis.SetLogger(observability.RedisLogger{})
	cfg, err := config.Load()
	if err != nil {
		log.Fatal(err)
	}

	db, err := database.Open(cfg.DatabaseURL)
	if err != nil {
		log.Fatal("Не удалось настроить подключение к PostgreSQL")
	}
	defer db.Close()

	var cache *redis.Client
	var cacheReplica *redis.Client
	if len(cfg.RedisSentinelAddrs) > 0 && os.Getenv("REDIS_URL") == "" {
		cache = redis.NewFailoverClient(&redis.FailoverOptions{
			MasterName:            cfg.RedisMasterName,
			SentinelAddrs:         cfg.RedisSentinelAddrs,
			SentinelUsername:      cfg.RedisSentinelUsername,
			SentinelPassword:      cfg.RedisSentinelPassword,
			Username:              cfg.RedisUsername,
			Password:              cfg.RedisPassword,
			DB:                    cfg.RedisDB,
			MaxRetries:            5,
			DialTimeout:           2 * time.Second,
			ReadTimeout:           2 * time.Second,
			WriteTimeout:          2 * time.Second,
			ContextTimeoutEnabled: true,
		})
	} else {
		redisOptions, err := redis.ParseURL(cfg.RedisURL)
		if err != nil {
			log.Fatal("Некорректный REDIS_URL")
		}
		redisOptions.ContextTimeoutEnabled = true
		cache = redis.NewClient(redisOptions)
		if os.Getenv("REDIS_REPLICA_URL") != "" {
			replicaOptions, err := redis.ParseURL(cfg.RedisReplicaURL)
			if err != nil {
				log.Fatal("Некорректный REDIS_REPLICA_URL")
			}
			replicaOptions.ContextTimeoutEnabled = true
			cacheReplica = redis.NewClient(replicaOptions)
			defer cacheReplica.Close()
		}
	}
	defer cache.Close()
	content, err := mongo.Connect(options.Client().ApplyURI(cfg.MongoURI).
		SetServerSelectionTimeout(2 * time.Second).SetTimeout(4 * time.Second))
	if err != nil {
		log.Fatal("Не удалось настроить подключение к MongoDB")
	}
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		content.Disconnect(ctx)
	}()

	// Создаем основной обработчик
	baseHandler := api.New(db, content.Database(cfg.MongoDB), cache, cfg.CookieSecure, cacheReplica)

	// Оборачиваем его в middleware для метрик
	appHandler := metricsMiddleware(baseHandler)

	// Отдельный mux для служебных эндпоинтов (чтобы /metrics не попадал в общую статистику)
	mux := http.NewServeMux()
	mux.Handle("/metrics", promhttp.Handler())
	mux.Handle("/", appHandler)

	server := &http.Server{
		Addr:              ":" + cfg.ServerPort,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	done := make(chan struct{})
	go func() {
		<-ctx.Done()
		grace, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := server.Shutdown(grace); err != nil {
			log.Print(err)
		}
		close(done)
	}()

	log.Printf("Poster API слушает %s", server.Addr)
	if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
	<-done
}
