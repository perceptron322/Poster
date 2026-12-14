package api

import (
	"context"
	"fmt"
	"strconv"
	"time"
)

type location struct {
	ID       int    `json:"id"`
	Name     string `json:"name"`
	Address  string `json:"address"`
	Capacity int    `json:"capacity"`
}

type event struct {
	ID            int       `json:"id"`
	Title         string    `json:"title"`
	Description   string    `json:"description"`
	Cover         string    `json:"cover"`
	StartsAt      time.Time `json:"starts_at"`
	Duration      float64   `json:"duration_minutes"`
	Type          string    `json:"type"`
	Price         string    `json:"ticket_price"`
	Status        string    `json:"status"`
	OrganizerID   int       `json:"organizer_id"`
	OrganizerName string    `json:"organizer_name"`
	Location      location  `json:"location"`
	Available     int       `json:"available"`
}

const occupiedSeats = `(SELECT count(*) FROM orders o JOIN tickets t USING(order_id)
	WHERE o.event_id=e.event_id AND t.status IN ('valid','used'))`

const eventSelect = `SELECT e.event_id,e.title,coalesce(e.description,''),coalesce(e.cover,''),e.datetime,
	extract(epoch FROM e.duration)/60,e.type,e.ticket_price,e.status,u.user_id,u.name,
	l.location_id,l.name,l.address,l.capacity,
	CASE WHEN e.status='published' AND e.datetime>now() THEN greatest(0,l.capacity-` + occupiedSeats + `) ELSE 0 END
	FROM events e JOIN users u USING(user_id) JOIN locations l USING(location_id) `

const upcoming = "e.status='published' AND e.datetime>now()"

func scanEvent(row scanner) (event, error) {
	var e event
	err := row.Scan(&e.ID, &e.Title, &e.Description, &e.Cover, &e.StartsAt, &e.Duration, &e.Type, &e.Price, &e.Status,
		&e.OrganizerID, &e.OrganizerName, &e.Location.ID, &e.Location.Name, &e.Location.Address, &e.Location.Capacity, &e.Available)
	return e, err
}

func getEvent(ctx context.Context, db reader, id int) (event, error) {
	return scanEvent(db.QueryRowContext(ctx, eventSelect+" WHERE e.event_id=$1", id))
}

func (s *server) publicEvent(r request) (any, error) {
	return s.cachedPublicEvent(r)
}

func (s *server) catalog(r request) (any, error) {
	from, to, err := period(r)
	if err != nil {
		return nil, err
	}

	q := r.URL.Query()
	kind := q.Get("type")
	if kind != "" && !eventType(kind) {
		return nil, invalid("Неизвестный тип мероприятия")
	}

	where := upcoming
	args := []any{}
	add := func(expr string, value any) {
		args = append(args, value)
		where += " AND " + fmt.Sprintf(expr, len(args))
	}

	// 1. Поиск по названию
	if name := q.Get("q"); name != "" {
		add("strpos(lower(e.title),lower($%d))>0", name)
	}

	// 2. Тип мероприятия
	if kind != "" {
		add("e.type=$%d", kind)
	}

	// 3. Даты
	if from != nil {
		add("e.datetime >= $%d", *from)
	}
	if to != nil {
		add("e.datetime < $%d", *to)
	}

	// 4. Фильтр по цене (минимум)
	if priceMinStr := q.Get("price_min"); priceMinStr != "" {
		if priceMin, err := strconv.ParseFloat(priceMinStr, 64); err == nil {
			add("e.ticket_price::numeric >= $%d", priceMin)
		}
	}

	// 5. Фильтр по цене (максимум)
	if priceMaxStr := q.Get("price_max"); priceMaxStr != "" {
		if priceMax, err := strconv.ParseFloat(priceMaxStr, 64); err == nil {
			add("e.ticket_price::numeric <= $%d", priceMax)
		}
	}

	// 6. Фильтр по локации
	if locStr := q.Get("location_id"); locStr != "" {
		if locID, err := strconv.Atoi(locStr); err == nil && locID > 0 {
			add("e.location_id = $%d", locID)
		}
	}

	// 7. Сортировка
	orderBy := "e.datetime ASC, e.event_id ASC" // по умолчанию
	sortBy := q.Get("sort_by")
	sortOrder := q.Get("sort_order")

	if sortOrder != "asc" && sortOrder != "desc" {
		sortOrder = "asc"
	}

	switch sortBy {
	case "price":
		orderBy = fmt.Sprintf("e.ticket_price::numeric %s, e.datetime ASC", sortOrder)
	case "popularity":
		// Сортировка по количеству проданных билетов (убывание)
		orderBy = fmt.Sprintf("(SELECT count(*) FROM orders o JOIN tickets t USING(order_id) WHERE o.event_id=e.event_id AND t.status IN ('valid','used')) %s, e.datetime ASC", sortOrder)
	case "date":
		fallthrough
	default:
		orderBy = fmt.Sprintf("e.datetime %s, e.event_id ASC", sortOrder)
	}

	return s.listEvents(r, where, args, orderBy)
}

func (s *server) myEvents(r request) (any, error) {
	// Добавляем сортировку по дате убывания для кабинета организатора
	return s.listEvents(r, "e.user_id=$1", []any{r.user.ID}, "e.datetime DESC, e.event_id DESC")
}

func (s *server) listEvents(r request, where string, args []any, orderBy string) (any, error) {
	limit, offset, err := pagination(r)
	if err != nil {
		return nil, err
	}

	// Добавляем orderBy в SQL-запрос
	sql := eventSelect + " WHERE " + where + fmt.Sprintf(" ORDER BY %s LIMIT $%d OFFSET $%d", orderBy, len(args)+1, len(args)+2)

	rows, err := s.db.QueryContext(r.Context(), sql, append(args, limit, offset)...)
	if err != nil {
		return nil, err
	}
	return collect(rows, scanEvent)
}

func (s *server) locations(r request) (any, error) {
	limit, offset, err := pagination(r)
	if err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(r.Context(), "SELECT location_id,name,address,capacity FROM locations ORDER BY location_id LIMIT $1 OFFSET $2", limit, offset)
	if err != nil {
		return nil, err
	}
	return collect(rows, func(row scanner) (location, error) {
		var l location
		err := row.Scan(&l.ID, &l.Name, &l.Address, &l.Capacity)
		return l, err
	})
}

type booking struct {
	EventID int       `json:"event_id"`
	Start   time.Time `json:"start"`
	End     time.Time `json:"end"`
}

func (s *server) bookings(r request) (any, error) {
	limit, offset, err := pagination(r)
	if err != nil {
		return nil, err
	}
	from, to, err := period(r)
	if err != nil {
		return nil, err
	}
	var exists bool
	if err := s.db.QueryRowContext(r.Context(), "SELECT EXISTS(SELECT FROM locations WHERE location_id=$1)", r.id).Scan(&exists); err != nil {
		return nil, err
	}
	if !exists {
		return nil, missing
	}
	rows, err := s.db.QueryContext(r.Context(), `SELECT event_id,start_time,end_time FROM location_bookings
		WHERE location_id=$1 AND end_time>coalesce($2::timestamptz,now()) AND ($3::timestamptz IS NULL OR start_time<$3)
		ORDER BY start_time,event_id LIMIT $4 OFFSET $5`, r.id, from, to, limit, offset)
	if err != nil {
		return nil, err
	}
	return collect(rows, func(row scanner) (booking, error) {
		var b booking
		err := row.Scan(&b.EventID, &b.Start, &b.End)
		return b, err
	})
}
