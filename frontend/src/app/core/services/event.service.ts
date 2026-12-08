import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';

export interface Event {
  id: number;
  title: string;
  description: string;
  cover: string;
  starts_at: string;
  duration_minutes: number;
  type: 'concert' | 'lecture' | 'theatre' | 'festival' | 'other';
  ticket_price: string;
  status: 'published' | 'cancelled' | 'finished';
  location: { id: number; name: string; address: string; capacity: number };
  available: number;
}

export interface EventPage {
  event_id: number;
  summary: string;
  rating: { count: number; avg: number | null };
  details: any;
}

@Injectable({ providedIn: 'root' })
export class EventService {
  constructor(private api: ApiService) {}

  listEvents(params?: any): Observable<Event[]> {
    return this.api.get<Event[]>('/events', params);
  }

  getEvent(id: number): Observable<Event> {
    return this.api.get<Event>(`/events/${id}`);
  }

  getEventPage(id: number): Observable<EventPage> {
    return this.api.get<EventPage>(`/events/${id}/page`);
  }
}