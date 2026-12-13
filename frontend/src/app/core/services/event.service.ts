import { Injectable } from '@angular/core';
import { HttpClient, HttpParams ,HttpResponse} from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { map, tap } from 'rxjs/operators';

export interface EventFilters {
  search?: string;
  type?: string;
  dateFrom?: string;
  dateTo?: string;
  priceMin?: number;
  priceMax?: number;
  locationId?: number;
  genre?: string;
  sortBy?: 'date' | 'price' | 'popularity';
  sortOrder?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

export interface Location {
  id: number;
  name: string;
  address: string;
  capacity?: number;
}

export interface EventModel {
  id: number;
  title: string;
  description: string;
  cover?: string;
  starts_at: string;
  duration_minutes: number;
  type: string;
  ticket_price: string;
  available: number;
  location: Location;
  status?: string;
}

export interface EventPage {
  summary?: string;
  details?: {
    genre?: string;
    age_limit?: number;
  };
  rating?: {
    avg: number;
    count: number;
  };
  gallery?: string[];
}

@Injectable({ providedIn: 'root' })
export class EventService {
  private readonly baseUrl = `${environment.apiUrl}/events`;

  constructor(private http: HttpClient) {}

  listEvents(filters: EventFilters = {}): Observable<EventModel[]> {
    let params = new HttpParams();

    if (filters.search) {
      params = params.set('q', filters.search); // Было 'search', стало 'q'
    }
    if (filters.type) {
      params = params.set('type', filters.type);
    }
    if (filters.dateFrom) {
      params = params.set('date_from', filters.dateFrom);
    }
    if (filters.dateTo) {
      params = params.set('date_to', filters.dateTo);
    }
    if (filters.priceMin !== undefined) {
      params = params.set('price_min', filters.priceMin.toString());
    }
    if (filters.priceMax !== undefined) {
      params = params.set('price_max', filters.priceMax.toString());
    }
    if (filters.locationId) {
      params = params.set('location_id', filters.locationId.toString());
    }
    if (filters.genre) {
      params = params.set('genre', filters.genre);
    }
    if (filters.sortBy) {
      params = params.set('sort_by', filters.sortBy);
    }
    if (filters.sortOrder) {
      params = params.set('sort_order', filters.sortOrder);
    }
    if (filters.limit) {
      params = params.set('limit', filters.limit.toString());
    }
    if (filters.offset) {
      params = params.set('offset', filters.offset.toString());
    }

    return this.http.get<EventModel[]>(this.baseUrl, { params });
  }

  getEvent(id: number): Observable<EventModel> {
    return this.http.get<EventModel>(`${this.baseUrl}/${id}`, { observe: 'response' }).pipe(
      // 1. tap выполняет побочный эффект (логирование), но пропускает ответ дальше неизменным
      tap((response: HttpResponse<EventModel>) => {
        const cacheStatus = response.headers.get('X-Cache-Status');
        
        if (cacheStatus?.includes('Redis')) {
          console.log(`%c⚡ [REDIS] Данные мероприятия ${id} получены из кэша!`, 'color: #155724; font-weight: bold; background: #d4edda; padding: 4px 8px; border-radius: 4px;');
        } else if (cacheStatus?.includes('PostgreSQL')) {
          console.log(`%c🗄️ [POSTGRESQL] Данные мероприятия ${id} получены из базы (Cache Miss)!`, 'color: #004085; font-weight: bold; background: #cce5ff; padding: 4px 8px; border-radius: 4px;');
        } else {
          console.log(`ℹ️ [UNKNOWN] Статус кэша: ${cacheStatus || 'не указан'}`);
        }
      }),
      // 2. map преобразует весь HttpResponse обратно в простой EventModel, 
      // чтобы компоненты, которые используют этот сервис, не сломались
      map((response: HttpResponse<EventModel>) => response.body as EventModel)
    );
  }

  getEventPage(id: number): Observable<EventPage> {
    return this.http.get<EventPage>(`${this.baseUrl}/${id}/page`);
  }

  // Для организатора
  getMyEvents(): Observable<EventModel[]> {
    // Правильный путь согласно бэкенду: /api/v1/me/events
    return this.http.get<EventModel[]>(`${environment.apiUrl}/me/events`);
  }

  createEvent(event: Partial<EventModel>): Observable<EventModel> {
    return this.http.post<EventModel>(this.baseUrl, event);
  }

  updateEvent(id: string | number, event: Partial<EventModel>): Observable<EventModel> {
    return this.http.put<EventModel>(`${this.baseUrl}/${id}`, event);
  }

  cancelEvent(id: number): Observable<void> {
    return this.http.post<void>(`${this.baseUrl}/${id}/cancel`, {});
  }

  putEventPage(id: number, page: Partial<EventPage>): Observable<void> {
    return this.http.put<void>(`${this.baseUrl}/${id}/page`, page);
  }
  getLocations(): Observable<Location[]> {
    // Бэкенд уже имеет этот эндпоинт: GET /api/v1/locations
    return this.http.get<Location[]>(`${environment.apiUrl}/locations`);
  }
}