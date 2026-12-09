import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

// EventModel — формат ответа бэкенда для чтения (snake_case + location)
export interface EventModel {
  id: number;
  title: string;
  description: string;
  cover?: string;
  starts_at: string;
  duration_minutes: number;
  type: string;
  ticket_price: string;
  location: { id: number; name: string; address: string; capacity: number };
  available: number;
  status?: string;
  organizer_id?: number;
  organizer_name?: string;
}

export interface EventPage {
  summary: string;
  details: {
    genre?: string;
    age_limit?: number;
  };
  program: any[];
  performer_ids: string[];
  gallery: string[];
  rating?: { avg: number; count: number };
}

export type EventDto = Record<string, any>;

@Injectable({ providedIn: 'root' })
export class EventService {
  private http = inject(HttpClient);
  private baseUrl = '/api/v1/events';

  listEvents(params?: { limit?: number; offset?: number }): Observable<EventModel[]> {
    return this.http.get<EventModel[]>(this.baseUrl, { params, withCredentials: true });
  }

  getEvent(id: number): Observable<EventModel> {
    return this.http.get<EventModel>(`${this.baseUrl}/${id}`, { withCredentials: true });
  }

  getEventPage(id: number): Observable<EventPage> {
    return this.http.get<EventPage>(`${this.baseUrl}/${id}/page`, { withCredentials: true });
  }

  getMyEvents(): Observable<EventModel[]> {
    return this.http.get<EventModel[]>('/api/v1/me/events', { withCredentials: true });
  }

  createEvent(data: any): Observable<any> {
    return this.http.post<any>(this.baseUrl, data, { withCredentials: true });
  }

  updateEvent(id: string, data: any): Observable<any> {
    return this.http.patch<any>(`${this.baseUrl}/${id}`, data, { withCredentials: true });
  }

  putEventPage(id: string | number, page: EventPage): Observable<void> {
    return this.http.put<void>(`${this.baseUrl}/${id}/page`, page, { withCredentials: true });
  }

  cancelEvent(id: string | number): Observable<void> {
    return this.http.post<void>(`${this.baseUrl}/${id}/cancel`, {}, { withCredentials: true });
  }
}