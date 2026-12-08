import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

// Event — формат ответа бэкенда для чтения (snake_case + location)
export interface Event {
  id: number;
  title: string;
  description: string;
  cover?: string;
  starts_at: string;
  duration_minutes: number;
  type: string;
  ticket_price: string;
  location: { id: number; name: string; address: string };
  available: number;
  status?: string;
}

// EventPage — страница мероприятия из MongoDB
export interface EventPage {
  summary?: string;
  details?: { genre?: string; ageLimit?: number };
  rating?: { avg: number; count: number };
  program?: any[];
  performerIds?: number[];
  gallery?: string[];
}

// EventDto — формат для создания/обновления (camelCase)
export interface EventDto {
  id: string;
  title: string;
  description: string;
  cover?: string;
  startsAt: string;
  durationMinutes: number;
  type: string;
  ticketPrice: string;
  locationId: string;
  status: 'draft' | 'published' | 'cancelled';
  ticketsSold?: number;
  ticketsTotal?: number;
}

@Injectable({ providedIn: 'root' })
export class EventService {
  private http = inject(HttpClient);
  private baseUrl = '/api/v1/events';

  // Чтение — snake_case Event
  listEvents(params?: { limit?: number; offset?: number }): Observable<Event[]> {
    return this.http.get<Event[]>(this.baseUrl, { params, withCredentials: true });
  }

  getEvent(id: number): Observable<Event> {
    return this.http.get<Event>(`${this.baseUrl}/${id}`, { withCredentials: true });
  }

  getEventPage(id: number): Observable<EventPage> {
    return this.http.get<EventPage>(`${this.baseUrl}/${id}/page`, { withCredentials: true });
  }

  getMyEvents(): Observable<EventDto[]> {
    return this.http.get<EventDto[]>(`${this.baseUrl}/my`, { withCredentials: true });
  }

  // Запись — camelCase EventDto
  createEvent(data: Partial<EventDto>): Observable<EventDto> {
    return this.http.post<EventDto>(this.baseUrl, data, { withCredentials: true });
  }

  updateEvent(id: string, data: Partial<EventDto>): Observable<EventDto> {
    return this.http.put<EventDto>(`${this.baseUrl}/${id}`, data, { withCredentials: true });
  }

  putEventPage(id: string | number, page: EventPage): Observable<void> {
    return this.http.put<void>(`${this.baseUrl}/${id}/page`, page, { withCredentials: true });
  }

  cancelEvent(id: string | number): Observable<void> {
    return this.http.post<void>(`${this.baseUrl}/${id}/cancel`, {}, { withCredentials: true });
  }
}