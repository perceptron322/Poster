import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';

export interface TicketReservation { reservation_id: string; expires_at: string; }

@Injectable({ providedIn: 'root' })
export class ReservationService {
  constructor(private api: ApiService) {}
  reserve(eventId: number): Observable<TicketReservation> { return this.api.post<TicketReservation>(`/events/${eventId}/reservations`, {}); }
  release(eventId: number, reservationId: string): Observable<void> { return this.api.delete<void>(`/events/${eventId}/reservations?reservation_id=${reservationId}`); }
}