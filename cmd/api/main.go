package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/perceptron322/poster/internal/api"
	"github.com/perceptron322/poster/internal/config"
	"github.com/perceptron322/poster/internal/database"
	"github.com/redis/go-redis/v9"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatal(err)
	}
	db, err := database.Open(cfg.DatabaseURL)
	if err != nil {
		log.Fatal("Не удалось настроить подключение к PostgreSQL")
	}
	defer db.Close()
	redisOptions, err := redis.ParseURL(cfg.RedisURL)
	if err != nil {
		log.Fatal("Некорректный REDIS_URL")
	}
	cache := redis.NewClient(redisOptions)
	defer cache.Close()
	replicaOptions, err := redis.ParseURL(cfg.RedisReplicaURL)
	if err != nil {
		log.Fatal("Некорректный REDIS_REPLICA_URL")
	}
	cacheReplica := redis.NewClient(replicaOptions)
	defer cacheReplica.Close()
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
	server := &http.Server{
		Addr: ":" + cfg.ServerPort, Handler: api.New(db, content.Database(cfg.MongoDB), cache, cfg.CookieSecure, cacheReplica),
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second,
		WriteTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second,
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
