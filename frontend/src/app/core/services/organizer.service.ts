import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';
import { EventModel } from './event.service';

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

  createEvent(event: NewEvent): Observable<EventModel> {
    return this.api.post<EventModel>('/events', event);
  }
  updateEvent(id: number, event: EventPatch): Observable<EventModel> {
    return this.api.patch<EventModel>(`/events/${id}`, event);
  }
  cancelEvent(id: number): Observable<EventModel> {
    return this.api.post<EventModel>(`/events/${id}/cancel`, {});
  }
  getMyEvents(params?: any): Observable<EventModel[]> {
    return this.api.get<EventModel[]>('/me/events', params);
  }
  updateEventPage(id: number, pageData: any): Observable<any> {
    return this.api.put<any>(`/events/${id}/page`, pageData);
  }
}