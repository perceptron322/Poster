import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';
import { Event } from './event.service';

export interface NewEvent {
  title: string; description: string; cover: string; starts_at: string;
  duration_minutes: number; type: string; ticket_price: string; location_id: number;
}
export interface EventPatch {
  title?: string; description?: string; cover?: string; starts_at?: string;
  duration_minutes?: number; type?: string; ticket_price?: string; location_id?: number;
}

@Injectable({ providedIn: 'root' })
export class OrganizerService {
  constructor(private api: ApiService) {}
  createEvent(event: NewEvent): Observable<Event> { return this.api.post<Event>('/events', event); }
  updateEvent(id: number, event: EventPatch): Observable<Event> { return this.api.patch<Event>(`/events/${id}`, event); }
  cancelEvent(id: number): Observable<Event> { return this.api.post<Event>(`/events/${id}/cancel`, {}); }
  getMyEvents(params?: any): Observable<Event[]> { return this.api.get<Event[]>('/me/events', params); }
  updateEventPage(id: number, pageData: any): Observable<any> { return this.api.put<any>(`/events/${id}/page`, pageData); }
}