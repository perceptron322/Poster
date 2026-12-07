package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"strconv"
	"time"

	"github.com/redis/go-redis/v9"
	"go.mongodb.org/mongo-driver/v2/bson"
)

const eventCacheTTL = time.Minute
const ticketReservationTTL = 15 * time.Minute

func eventCacheKey(id int) string        { return "poster:cache:event:v1:" + strconv.Itoa(id) }
func ticketReservationKey(id int) string { return fmt.Sprintf("poster:reservation:event:%d", id) }

func (s *server) invalidateTicketReservation(ctx context.Context, id int) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Second)
	defer cancel()
	if err := s.cache.Del(ctx, ticketReservationKey(id)).Err(); err != nil {
		log.Printf("Redis: не удалось сбросить резерв мероприятия %d: %v", id, err)
	}
}

type ticketReservation struct {
	Token     string    `json:"reservation_id"`
	ExpiresAt time.Time `json:"expires_at"`
}

func (s *server) reserveTicket(r request) (any, error) {
	ctx := r.Context()
	e, err := getEvent(ctx, s.db, r.id)
	if err != nil {
		return nil, err
	}
	if e.Available < 1 {
		return nil, conflict("Продажа закрыта или нет доступных билетов")
	}
	var raw [24]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return nil, err
	}
	token := hex.EncodeToString(raw[:])
	ok, err := s.cache.SetNX(ctx, ticketReservationKey(r.id), fmt.Sprintf("%d:%s", r.user.ID, token), ticketReservationTTL).Result()
	if err != nil {
		return nil, &problem{503, "unavailable", "Redis недоступен"}
	}
	if !ok {
		return nil, conflict("Билет уже зарезервирован")
	}
	return ticketReservation{token, time.Now().Add(ticketReservationTTL).UTC()}, nil
}

func (s *server) releaseTicket(r request) (any, error) {
	token := r.URL.Query().Get("reservation_id")
	want := fmt.Sprintf("%d:%s", r.user.ID, token)
	const script = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end`
	n, err := s.cache.Eval(r.Context(), script, []string{ticketReservationKey(r.id)}, want).Int()
	if err != nil {
		return nil, &problem{503, "unavailable", "Redis недоступен"}
	}
	if n == 0 {
		return nil, conflict("Резервирование не найдено или истекло")
	}
	return nil, nil
}

// cachedPublicEvent uses cache-aside: PostgreSQL is always the source of truth.
// Cache errors deliberately do not make the public catalogue unavailable.
func (s *server) cachedPublicEvent(r request) (any, error) {
	ctx := r.Context()
	var e event
	body, err := s.cache.Get(ctx, eventCacheKey(r.id)).Bytes()
	if err == nil {
		if err := json.Unmarshal(body, &e); err == nil {
			s.recordEventView(ctx, e.ID)
			return e, nil
		}
		log.Printf("Redis: повреждён кэш мероприятия %d", r.id)
	} else if !errors.Is(err, redis.Nil) {
		log.Printf("Redis: кэш мероприятия %d недоступен: %v", r.id, err)
	}

	e, err = scanEvent(s.db.QueryRowContext(ctx, eventSelect+" WHERE e.event_id=$1 AND "+upcoming, r.id))
	if err != nil {
		return nil, err
	}
	if body, err := json.Marshal(e); err == nil {
		if err := s.cache.Set(ctx, eventCacheKey(e.ID), body, eventCacheTTL).Err(); err != nil {
			log.Printf("Redis: не удалось сохранить кэш мероприятия %d: %v", e.ID, err)
		}
	}
	s.recordEventView(ctx, e.ID)
	return e, nil
}

func (s *server) invalidateEventCache(ctx context.Context, id int) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Second)
	defer cancel()
	if err := s.cache.Del(ctx, eventCacheKey(id)).Err(); err != nil && !errors.Is(err, redis.Nil) {
		log.Printf("Redis: не удалось сбросить кэш мероприятия %d: %v", id, err)
	}
}

type popularEvent struct {
	EventID int   `json:"event_id"`
	Views   int64 `json:"views"`
}

func viewsKey(now time.Time) string {
	return "poster:rank:event-views:" + now.UTC().Format("2006-01-02")
}

// recordEventView is an ephemeral domain metric, not a source of ticketing data.
func (s *server) recordEventView(ctx context.Context, id int) {
	now := time.Now().UTC()
	key := viewsKey(now)
	// Keep one daily ranking through the following two full UTC days.
	expires := time.Date(now.Year(), now.Month(), now.Day()+3, 0, 0, 0, 0, time.UTC)
	pipe := s.cache.Pipeline()
	pipe.ZIncrBy(ctx, key, 1, strconv.Itoa(id))
	pipe.ExpireAt(ctx, key, expires)
	if _, err := pipe.Exec(ctx); err != nil {
		log.Printf("Redis: не удалось учесть просмотр мероприятия %d: %v", id, err)
	}
}

func (s *server) popularEvents(r request) (any, error) {
	limit, offset, err := pagination(r)
	if err != nil {
		return nil, err
	}
	values, err := s.cache.ZRevRangeWithScores(r.Context(), viewsKey(time.Now()), int64(offset), int64(offset+limit-1)).Result()
	if err != nil {
		return nil, &problem{503, "unavailable", "Redis недоступен"}
	}
	items := make([]popularEvent, 0, len(values))
	for _, value := range values {
		id, err := strconv.Atoi(value.Member.(string))
		if err != nil {
			log.Printf("Redis: неверный идентификатор в рейтинге: %v", value.Member)
			continue
		}
		items = append(items, popularEvent{EventID: id, Views: int64(value.Score)})
	}
	return items, nil
}

const eventReportCacheKey = "poster:cache:report:events:v1"
const eventReportCacheTTL = 10 * time.Minute

// eventReport — материализованный отчёт из MongoDB.
type eventReport struct {
	ByType           []bson.M  `bson:"by_type" json:"by_type"`
	ByRatingBucket   []bson.M  `bson:"by_rating_bucket" json:"by_rating_bucket"`
	TopRatedEvents   []bson.M  `bson:"top_rated_events" json:"top_rated_events"`
	RefreshedAt      time.Time `bson:"refreshed_at" json:"refreshed_at"`
	SourceCollection string    `bson:"source_collection" json:"source_collection"`
}

// cachedEventReport реализует cache-aside для материализованного отчёта.
func (s *server) cachedEventReport(r request) (any, error) {
	ctx := r.Context()
	started := time.Now()

	body, err := s.cache.Get(ctx, eventReportCacheKey).Bytes()
	if err == nil {
		var report eventReport
		if json.Unmarshal(body, &report) == nil {
			log.Printf("Report cache HIT duration=%s", time.Since(started))
			return report, nil
		}
		log.Printf("Redis: повреждён кэш отчёта")
	} else if !errors.Is(err, redis.Nil) {
		log.Printf("Redis: кэш отчёта недоступен: %v", err)
	}

	log.Printf("Report cache MISS")

	var report eventReport
	err = s.content.Collection("event_report_summary").
		FindOne(ctx, bson.M{"_id": "summary"}).
		Decode(&report)
	if err != nil {
    	log.Printf("Report MongoDB query failed: %v", err)
    	return nil, contentError(err)
}

	body, err = json.Marshal(report)
	if err == nil {
		if err := s.cache.Set(ctx, eventReportCacheKey, body, eventReportCacheTTL).Err(); err != nil {
			log.Printf("Redis: не удалось сохранить кэш отчёта: %v", err)
		}
	}

	log.Printf("Report loaded from MongoDB duration=%s", time.Since(started))
	return report, nil
}
