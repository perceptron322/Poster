package config

import (
	"net/url"
	"testing"
)

func TestRedisURLUsesCredentialsAndPerNodeAddress(t *testing.T) {
	t.Setenv("REDIS_USER", "poster_app")
	t.Setenv("REDIS_PASSWORD", "p@ss:word")
	t.Setenv("REDIS_DB", "2")
	t.Setenv("REDIS_HOST", "redis-master")
	t.Setenv("REDIS_PORT", "6379")
	t.Setenv("REDIS_REPLICA_HOST", "redis-replica")
	t.Setenv("REDIS_REPLICA_PORT", "6380")
	t.Setenv("REDIS_URL", "")
	t.Setenv("REDIS_REPLICA_URL", "")

	for _, tc := range []struct {
		name, got, host string
	}{
		{name: "master", got: redisURL("REDIS_URL", "REDIS_HOST", "REDIS_PORT", "localhost", "6379", "REDIS_USER", "REDIS_PASSWORD"), host: "redis-master:6379"},
		{name: "replica", got: redisURL("REDIS_REPLICA_URL", "REDIS_REPLICA_HOST", "REDIS_REPLICA_PORT", "localhost", "6380", "REDIS_USER", "REDIS_PASSWORD"), host: "redis-replica:6380"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			u, err := url.Parse(tc.got)
			if err != nil {
				t.Fatalf("parse Redis URL: %v", err)
			}
			password, _ := u.User.Password()
			if u.Scheme != "redis" || u.Host != tc.host || u.Path != "/2" || u.User.Username() != "poster_app" || password != "p@ss:word" {
				t.Fatalf("unexpected Redis URL components: scheme=%q host=%q path=%q user=%q", u.Scheme, u.Host, u.Path, u.User.Username())
			}
		})
	}
}

func TestRedisURLExplicitValueOverridesEnvironment(t *testing.T) {
	explicit := (&url.URL{
		Scheme: "rediss",
		User:   url.UserPassword("override_user", "override_password"),
		Host:   "cache.example:6385",
		Path:   "/4",
	}).String()
	t.Setenv("REDIS_URL", explicit)
	got := redisURL("REDIS_URL", "REDIS_HOST", "REDIS_PORT", "localhost", "6379", "REDIS_USER", "REDIS_PASSWORD")
	if got != explicit {
		t.Fatalf("redisURL() = %q, want explicit URL", got)
	}
}
