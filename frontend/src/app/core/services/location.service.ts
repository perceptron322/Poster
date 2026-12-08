import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';

export interface Location { id: number; name: string; address: string; capacity: number; }
export interface Booking { event_id: number; start: string; end: string; }

@Injectable({ providedIn: 'root' })
export class LocationService {
  constructor(private api: ApiService) {}
  listLocations(params?: any): Observable<Location[]> { return this.api.get<Location[]>('/locations', params); }
  getBookings(locationId: number, params?: any): Observable<Booking[]> { return this.api.get<Booking[]>(`/locations/${locationId}/bookings`, params); }
}