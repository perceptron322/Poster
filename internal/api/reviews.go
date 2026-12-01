package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"
	"unicode/utf8"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
	"go.mongodb.org/mongo-driver/v2/mongo/readconcern"
	"go.mongodb.org/mongo-driver/v2/mongo/readpref"
	"go.mongodb.org/mongo-driver/v2/mongo/writeconcern"
)

// ============================================================
// МОДЕЛИ
// ============================================================

type rating struct {
	Count   int32    `bson:"count" json:"count"`
	Average *float64 `bson:"avg" json:"avg"`
}

type review struct {
	ID      bson.ObjectID `bson:"_id" json:"id"`
	EventID int32         `bson:"event_id" json:"event_id"`
	UserID  int32         `bson:"user_id" json:"user_id"`
	Rating  int32         `bson:"rating" json:"rating"`
	Text    string        `bson:"text,omitempty" json:"text,omitempty"`
	Created time.Time     `bson:"created_at" json:"created_at"`
	Version *int32        `bson:"schemaVersion" json:"-"`
}

// ============================================================
// ТРАНЗАКЦИЯ MONGODB — обёртка для драйвера v2
// v2: mongo.SessionContext заменён на context.Context
// ============================================================

// withMongoTransaction — обёртка над session.WithTransaction
// с корректными уровнями изоляции (Snapshot + Majority).
// В драйвере v2 колбэк принимает context.Context (не mongo.SessionContext).
// func (s *server) withMongoTransaction(
// 	ctx context.Context,
// 	fn func(sessionCtx context.Context) (any, error),
// ) error {
// 	session, err := s.content.Client().StartSession()
// 	if err != nil {
// 		return fmt.Errorf("создание сессии: %w", err)
// 	}
// 	defer session.EndSession(ctx)

// 	opts := options.Transaction().
// 		SetReadConcern(readconcern.Snapshot()).
// 		SetWriteConcern(writeconcern.Majority()).
// 		SetReadPreference(readpref.Primary())

// 	// Счётчик попыток для демонстрации
// 	attempt := 0

// 	_, err = session.WithTransaction(ctx, func(sessionCtx context.Context) (any, error) {
// 		attempt++
// 		fmt.Printf("[TXN ATTEMPT] Попытка #%d, SessionID: %v\n", attempt, session.ID())

// 		// Искусственная задержка для теста (удалить в проде!)
// 		if attempt == 1 {
// 			fmt.Println("[DEBUG] Ждём 3 секунды для возможности killOp...")
// 			time.Sleep(30 * time.Second)
// 		}

// 		return fn(sessionCtx)
// 	}, opts)

// 	fmt.Printf("[TXN COMPLETE] Транзакция завершена после %d попыток. Error: %v\n", attempt, err)
// 	return err
// }

func (s *server) withMongoTransaction(
	ctx context.Context,
	fn func(sessionCtx context.Context) (any, error),
) (any, error) { // ИЗМЕНЕНО: теперь возвращает (any, error)
	session, err := s.content.Client().StartSession()
	if err != nil {
		return nil, fmt.Errorf("создание сессии: %w", err) // ИЗМЕНЕНО: возвращаем nil, err
	}
	defer session.EndSession(ctx)

	opts := options.Transaction().
		SetReadConcern(readconcern.Snapshot()).
		SetWriteConcern(writeconcern.Majority()).
		SetReadPreference(readpref.Primary())

	// ИЗМЕНЕНО: сохраняем результат колбэка в переменную result
	result, err := session.WithTransaction(ctx, func(sessionCtx context.Context) (any, error) {
		return fn(sessionCtx)
	}, opts)

	return result, err // ИЗМЕНЕНО: возвращаем оба значения
}

// ============================================================
// АГРЕГАЦИЯ РЕЙТИНГА
// ============================================================

// reviewRating — агрегация рейтинга вне транзакции (для GET-эндпоинтов).
func (s *server) reviewRating(ctx context.Context, id int) (rating, error) {
	cursor, err := s.content.Collection("reviews").Aggregate(ctx, bson.A{
		bson.M{"$match": bson.M{"event_id": id}},
		bson.M{"$group": bson.M{"_id": nil, "count": bson.M{"$sum": 1}, "avg": bson.M{"$avg": "$rating"}}},
		bson.M{"$project": bson.M{"count": 1, "avg": bson.M{"$round": bson.A{"$avg", 2}}}},
	})
	if err != nil {
		return rating{}, contentError(err)
	}
	defer cursor.Close(ctx)

	var result rating
	if cursor.Next(ctx) {
		err = cursor.Decode(&result)
	} else {
		err = cursor.Err()
	}
	return result, contentError(err)
}

// reviewRatingInSession — та же агрегация внутри транзакции (snapshot).
func (s *server) reviewRatingInSession(ctx context.Context, id int) (rating, error) {
	cursor, err := s.content.Collection("reviews").Aggregate(ctx, bson.A{
		bson.M{"$match": bson.M{"event_id": id}},
		bson.M{"$group": bson.M{"_id": nil, "count": bson.M{"$sum": 1}, "avg": bson.M{"$avg": "$rating"}}},
		bson.M{"$project": bson.M{"count": 1, "avg": bson.M{"$round": bson.A{"$avg", 2}}}},
	})
	if err != nil {
		return rating{}, contentError(err)
	}
	defer cursor.Close(ctx)

	var result rating
	if cursor.Next(ctx) {
		err = cursor.Decode(&result)
	} else {
		err = cursor.Err()
	}
	return result, contentError(err)
}

// ============================================================
// GET /events/{id}/reviews — список отзывов
// ============================================================

func (s *server) reviews(r request) (any, error) {
	limit, offset, err := pagination(r)
	if err != nil {
		return nil, err
	}
	ctx := r.Context()
	e, err := currentSnapshot(ctx, s.db, r.id, "")
	if err != nil {
		return nil, err
	}
	if e.Status == "cancelled" {
		return nil, missing
	}

	cursor, err := s.content.Collection("reviews").Find(ctx,
		bson.M{"event_id": r.id},
		options.Find().
			SetLimit(int64(limit)).
			SetSkip(int64(offset)).
			SetSort(bson.D{{Key: "created_at", Value: -1}, {Key: "_id", Value: -1}}),
	)
	if err != nil {
		return nil, contentError(err)
	}

	items := []review{}
	if err := cursor.All(ctx, &items); err != nil {
		return nil, contentError(err)
	}
	for _, v := range items {
		if v.Version != nil && *v.Version != 1 {
			return nil, errors.New("unsupported review version")
		}
	}
	return items, nil
}

// ============================================================
// POST /events/{id}/reviews — добавление отзыва
// ИСПРАВЛЕНО: транзакция MongoDB + идемпотентность (FindOne до InsertOne)
// ============================================================

func (s *server) addReview(r request) (any, error) {
	var in struct {
		Rating int32  `json:"rating"`
		Text   string `json:"text"`
	}
	if err := decode(r, &in); err != nil {
		return nil, err
	}
	if in.Rating < 1 || in.Rating > 5 || utf8.RuneCountInString(in.Text) > 4000 {
		return nil, invalid("Оценка должна быть от 1 до 5, текст — до 4000 символов")
	}

	ctx := r.Context()

	// 1. PostgreSQL: завершить прошедшее опубликованное событие (если ещё не завершено).
	_, err := s.db.ExecContext(ctx, `UPDATE events e SET status='finished'
		WHERE event_id=$1 AND status='published' AND datetime+duration<=clock_timestamp()
		AND EXISTS(SELECT FROM orders WHERE event_id=e.event_id AND user_id=$2 AND status='paid')`,
		r.id, r.user.ID)
	if err != nil {
		return nil, err
	}

	// 2. PostgreSQL-транзакция: проверить статус и оплату.
	//    transaction — generic, возвращает (T, error).
	e, err := transaction(ctx, s.db, func(tx *sql.Tx) (snapshot, error) {
		snap, snapErr := currentSnapshot(ctx, tx, r.id, "")
		if snapErr != nil {
			return snapshot{}, snapErr
		}
		if snap.Status == "cancelled" {
			return snapshot{}, missing
		}
		if snap.Status != "finished" {
			return snapshot{}, conflict("Отзывы принимаются после завершения мероприятия")
		}
		var paid bool
		if err := tx.QueryRowContext(ctx,
			"SELECT EXISTS(SELECT FROM orders WHERE event_id=$1 AND user_id=$2 AND status='paid')",
			r.id, r.user.ID,
		).Scan(&paid); err != nil {
			return snapshot{}, err
		}
		if !paid {
			return snapshot{}, forbidden
		}
		return snap, nil
	})
	if err != nil {
		return nil, err
	}

	// 3. MongoDB-транзакция: идемпотентность + вставка + пересчёт рейтинга.
	//    В драйвере v2 колбэк принимает context.Context.
	var created review
	_, err = s.withMongoTransaction(ctx, func(sessionCtx context.Context) (any, error) { // <-- Добавили "_," здесь
		reviews := s.content.Collection("reviews")
		pages := s.content.Collection("event_pages")

		// 3.1 Идемпотентность: сначала ищем существующий отзыв.
		var existing review
		findErr := reviews.FindOne(sessionCtx, bson.M{
			"event_id": r.id,
			"user_id":  r.user.ID,
		}).Decode(&existing)

		if findErr == nil {
			if existing.Rating != in.Rating || existing.Text != in.Text {
				return nil, conflict("Вы уже оставили отзыв с другим содержимым")
			}
			created = existing
			return nil, nil // идемпотентный успех
		}
		if !errors.Is(findErr, mongo.ErrNoDocuments) {
			return nil, contentError(findErr)
		}

		// 3.2 Проверка event_pages с поддерживаемой версией схемы.
		if err := pages.FindOne(sessionCtx, bson.M{
			"_id":           r.id,
			"event.type":    e.Type,
			"schemaVersion": bson.M{"$in": bson.A{nil, 1, 2}},
		}).Err(); err != nil {
			return nil, contentError(err)
		}

		// 3.3 Вставка отзыва.
		version := int32(1)
		item := review{
			ID:      bson.NewObjectID(),
			EventID: int32(r.id),
			UserID:  int32(r.user.ID),
			Rating:  in.Rating,
			Text:    in.Text,
			Created: time.Now().UTC().Truncate(time.Millisecond),
			Version: &version,
		}
		if _, err := reviews.InsertOne(sessionCtx, item); err != nil {
			if mongo.IsDuplicateKeyError(err) {
				return nil, conflict("Вы уже оставили отзыв")
			}
			return nil, contentError(err)
		}

		// 3.4 Пересчёт рейтинга в той же транзакции (snapshot).
		score, err := s.reviewRatingInSession(sessionCtx, r.id)
		if err != nil {
			return nil, err
		}

		// 3.5 Обновление кэша rating в event_pages.
		_, err = pages.UpdateOne(sessionCtx,
			bson.M{"_id": r.id},
			bson.M{"$set": bson.M{
				"rating":    score,
				"event":     e,
				"synced_at": time.Now().UTC(),
			}},
		)
		if err != nil {
			return nil, contentError(err)
		}

		created = item
		return nil, nil
	})
	if err != nil {
		return nil, err
	}
	return created, nil
}

// ============================================================
// POST /events/{id}/reviews/bulk — пакетная вставка отзывов
// ДВА типа операций Bulk API:
//   1. InsertOneModel  → reviews (N отзывов)
//   2. UpdateOneModel  → event_pages (1 документ — кэш rating)
// ============================================================

// POST /events/{id}/reviews/bulk — пакетная вставка/обновление отзывов
func (s *server) addReviewsBulk(r request) (any, error) {
	// 1. Ожидаем объект с полем reviews, а не голый массив
	var in struct {
		Reviews []struct {
			UserID int32  `json:"user_id"`
			Rating int32  `json:"rating"`
			Text   string `json:"text"`
		} `json:"reviews"`
	}

	if err := decode(r, &in); err != nil {
		return nil, err
	}

	if len(in.Reviews) == 0 {
		return nil, invalid("Пустой список отзывов")
	}
	if len(in.Reviews) > 1000 {
		return nil, invalid("Не более 1000 отзывов за раз")
	}
	for _, v := range in.Reviews {
		if v.Rating < 1 || v.Rating > 5 || utf8.RuneCountInString(v.Text) > 4000 {
			return nil, invalid("Оценка 1–5, текст до 4000 символов")
		}
	}

	ctx := r.Context()
	e, err := currentSnapshot(ctx, s.db, r.id, "")
	if err != nil {
		return nil, err
	}
	if e.Status == "cancelled" {
		return nil, missing
	}

	now := time.Now().UTC().Truncate(time.Millisecond)

	// 2. Формируем модели для BulkWrite
	reviewModels := make([]mongo.WriteModel, 0, len(in.Reviews))
	for _, v := range in.Reviews {
		model := mongo.NewUpdateOneModel().
			SetFilter(bson.M{
				"event_id": int32(r.id),
				"user_id":  v.UserID,
			}).
			SetUpdate(bson.M{
				"$set": bson.M{
					"rating":        v.Rating,
					"text":          v.Text,
					"schemaVersion": int32(1),
				},
				"$setOnInsert": bson.M{
					"_id":           bson.NewObjectID(),
					"helpful_votes": int32(0),
					"created_at":    now,
				},
			}).
			SetUpsert(true) // Идемпотентность!

		reviewModels = append(reviewModels, model)
	}

	// 3. ОБЁРТКА ТРАНЗАКЦИИ (была пропущена в вашем фрагменте)
	result, err := s.withMongoTransaction(ctx, func(sessionCtx context.Context) (any, error) {
		reviewsColl := s.content.Collection("reviews")
		pagesColl := s.content.Collection("event_pages")

		// Операция 1: BulkWrite для reviews (unordered для частичного успеха)
		reviewOpts := options.BulkWrite().SetOrdered(false)
		reviewRes, reviewErr := reviewsColl.BulkWrite(sessionCtx, reviewModels, reviewOpts)

		var bulkErr *mongo.BulkWriteException
		if reviewErr != nil {
			if !errors.As(reviewErr, &bulkErr) {
				return nil, contentError(reviewErr) // Критическая ошибка, откат транзакции
			}
			// Если это BulkWriteException, продолжаем, чтобы обновить рейтинг на основе успешных вставок
		}

		inserted := int64(0)
		if reviewRes != nil {
			inserted = reviewRes.UpsertedCount + reviewRes.ModifiedCount
		}

		// Операция 2: Пересчёт рейтинга ВНУТРИ транзакции
		score, err := s.reviewRatingInSession(sessionCtx, r.id)
		if err != nil {
			return nil, err
		}

		// Операция 3: BulkWrite для event_pages (ordered=true, так как документ один)
		eventModels := []mongo.WriteModel{
			mongo.NewUpdateOneModel().
				SetFilter(bson.M{"_id": r.id}).
				SetUpdate(bson.M{"$set": bson.M{
					"rating":    score,
					"event":     e,
					"synced_at": now,
				}}),
		}

		eventOpts := options.BulkWrite().SetOrdered(true)
		_, eventErr := pagesColl.BulkWrite(sessionCtx, eventModels, eventOpts)
		if eventErr != nil {
			return nil, contentError(eventErr) // Ошибка кэша критична, откатываем всё
		}

		// 4. Формируем итоговый ответ
		resultMap := map[string]any{
			"processed": inserted,
			"rating":    score,
		}

		if bulkErr != nil && len(bulkErr.WriteErrors) > 0 {
			writeErrors := make([]map[string]any, 0, len(bulkErr.WriteErrors))
			for _, we := range bulkErr.WriteErrors {
				writeErrors = append(writeErrors, map[string]any{
					"index":   we.Index,
					"code":    we.Code,
					"message": we.Message,
				})
			}
			resultMap["errors"] = writeErrors
		}

		return resultMap, nil
	})

	if err != nil {
		return nil, err
	}

	return result, nil
}

// ============================================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
// ============================================================

// refreshRating — пересчитать рейтинг и обновить кэш в event_pages.
func (s *server) refreshRating(ctx context.Context, eventID int) (rating, error) {
	score, err := s.reviewRating(ctx, eventID)
	if err != nil {
		return rating{}, err
	}
	_, err = s.content.Collection("event_pages").UpdateOne(ctx,
		bson.M{"_id": eventID},
		bson.M{"$set": bson.M{
			"rating":    score,
			"synced_at": time.Now().UTC(),
		}},
	)
	if err != nil {
		return rating{}, contentError(err)
	}
	return score, nil
}
