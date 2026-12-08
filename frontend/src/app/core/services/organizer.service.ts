import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';
import { EventDto } from './event.service';   // ← EventDto, не Event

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

  createEvent(event: NewEvent): Observable<EventDto> {
    return this.api.post<EventDto>('/events', event);
  }
  updateEvent(id: number, event: EventPatch): Observable<EventDto> {
    return this.api.patch<EventDto>(`/events/${id}`, event);
  }
  cancelEvent(id: number): Observable<EventDto> {
    return this.api.post<EventDto>(`/events/${id}/cancel`, {});
  }
  getMyEvents(params?: any): Observable<EventDto[]> {
    return this.api.get<EventDto[]>('/me/events', params);
  }
  updateEventPage(id: number, pageData: any): Observable<any> {
    return this.api.put<any>(`/events/${id}/page`, pageData);
  }
}