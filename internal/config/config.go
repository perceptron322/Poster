package config

import (
	"fmt"
	"net"
	"net/url"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	ServerPort            string
	DatabaseURL           string
	MongoURI              string
	MongoDB               string
	RedisURL              string
	RedisReplicaURL       string
	RedisSentinelAddrs    []string
	RedisMasterName       string
	RedisUsername         string
	RedisPassword         string
	RedisDB               int
	RedisSentinelUsername string
	RedisSentinelPassword string
	CookieSecure          bool
}

func Load() (*Config, error) {
	dbURL, err := databaseURL()
	if err != nil {
		return nil, err
	}
	secure, err := strconv.ParseBool(envOr("COOKIE_SECURE", "false"))
	if err != nil {
		return nil, fmt.Errorf("COOKIE_SECURE: %w", err)
	}
	redisDB, err := strconv.Atoi(envOr("REDIS_DB", "0"))
	if err != nil || redisDB < 0 {
		return nil, fmt.Errorf("REDIS_DB must be a non-negative integer")
	}
	sentinelAddrs := splitAddresses(os.Getenv("REDIS_SENTINEL_ADDRS"))
	if len(sentinelAddrs) > 0 {
		for _, requiredSetting := range [][2]string{
			{"REDIS_MASTER_NAME", envOr("REDIS_MASTER_NAME", "poster-master")},
			{"REDIS_USER", os.Getenv("REDIS_USER")},
			{"REDIS_PASSWORD", os.Getenv("REDIS_PASSWORD")},
			{"REDIS_SENTINEL_CLIENT_USER", os.Getenv("REDIS_SENTINEL_CLIENT_USER")},
			{"REDIS_SENTINEL_CLIENT_PASSWORD", os.Getenv("REDIS_SENTINEL_CLIENT_PASSWORD")},
		} {
			key, value := requiredSetting[0], requiredSetting[1]
			if value == "" {
				return nil, fmt.Errorf("%s is required when REDIS_SENTINEL_ADDRS is configured", key)
			}
		}
	}
	return &Config{
		CookieSecure:          secure,
		ServerPort:            envOr("SERVER_PORT", "8081"),
		DatabaseURL:           dbURL,
		MongoURI:              mongoURI(),
		MongoDB:               envOr("MONGO_DB", "poster_content"),
		RedisURL:              redisURL("REDIS_URL", "REDIS_HOST", "REDIS_PORT", "localhost", "6379", "REDIS_USER", "REDIS_PASSWORD"),
		RedisReplicaURL:       redisURL("REDIS_REPLICA_URL", "REDIS_REPLICA_HOST", "REDIS_REPLICA_PORT", "localhost", "6380", "REDIS_USER", "REDIS_PASSWORD"),
		RedisSentinelAddrs:    sentinelAddrs,
		RedisMasterName:       envOr("REDIS_MASTER_NAME", "poster-master"),
		RedisUsername:         os.Getenv("REDIS_USER"),
		RedisPassword:         os.Getenv("REDIS_PASSWORD"),
		RedisDB:               redisDB,
		RedisSentinelUsername: os.Getenv("REDIS_SENTINEL_CLIENT_USER"),
		RedisSentinelPassword: os.Getenv("REDIS_SENTINEL_CLIENT_PASSWORD"),
	}, nil
}

func splitAddresses(raw string) []string {
	parts := strings.Split(raw, ",")
	addrs := make([]string, 0, len(parts))
	for _, part := range parts {
		if addr := strings.TrimSpace(part); addr != "" {
			addrs = append(addrs, addr)
		}
	}
	return addrs
}

func (c *Config) String() string {
	return fmt.Sprintf("Config{ServerPort:%s DatabaseURL:%s}", c.ServerPort, redact(c.DatabaseURL))
}

func databaseURL() (string, error) {
	if v := os.Getenv("DATABASE_URL"); v != "" {
		return v, nil
	}
	password, err := required("POSTGRES_PASSWORD")
	if err != nil {
		return "", err
	}
	u := url.URL{
		Scheme:   "postgres",
		User:     url.UserPassword(envOr("POSTGRES_USER", "poster"), password),
		Host:     envOr("POSTGRES_HOST", "localhost") + ":" + envOr("POSTGRES_PORT", "5433"),
		Path:     "/" + envOr("POSTGRES_DB", "poster"),
		RawQuery: "sslmode=" + envOr("POSTGRES_SSLMODE", "require"),
	}
	return u.String(), nil
}

func mongoURI() string {
	if uri := os.Getenv("MONGO_URI"); uri != "" {
		return uri
	}

	u := url.URL{
		Scheme: "mongodb",
		Host: net.JoinHostPort(
			envOr("MONGO_HOST", "localhost"),
			envOr("MONGO_PORT", "27018"),
		),
		Path: "/" + envOr("MONGO_DB", "poster_content"),
	}

	if password := os.Getenv("MONGO_PASSWORD"); password != "" {
		u.User = url.UserPassword(envOr("MONGO_USER", "poster"), password)
		u.Path = "/"
	}
	u.RawQuery = "authSource=admin&directConnection=true"

	return u.String()
}

func redisURL(explicit, hostKey, portKey, defaultHost, defaultPort, userKey, passwordKey string) string {
	if value := os.Getenv(explicit); value != "" {
		return value
	}
	u := url.URL{
		Scheme: "redis",
		Host:   net.JoinHostPort(envOr(hostKey, defaultHost), envOr(portKey, defaultPort)),
		Path:   "/" + envOr("REDIS_DB", "0"),
	}
	if user, password := os.Getenv(userKey), os.Getenv(passwordKey); user != "" {
		if password != "" {
			u.User = url.UserPassword(user, password)
		} else {
			u.User = url.User(user)
		}
	}
	return u.String()
}

func required(key string) (string, error) {
	v := os.Getenv(key)
	if v == "" {
		return "", fmt.Errorf("переменная окружения %s не задана", key)
	}
	return v, nil
}

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func redact(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return "<invalid url>"
	}
	return u.Redacted()
}
