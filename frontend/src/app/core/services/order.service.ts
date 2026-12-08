import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';
import { HttpHeaders } from '@angular/common/http';

export interface Order {
  id: number;
  event_id: number;
  event_title: string;
  status: 'pending' | 'paid' | 'refunded' | 'cancelled';
  total_price: string;
  tickets: { id: number; price: string; status: string }[];
}

@Injectable({ providedIn: 'root' })
export class OrderService {
  constructor(private api: ApiService) {}

  purchase(eventId: number, quantity: number, idempotencyKey: string): Observable<Order> {
    const headers = new HttpHeaders({ 'Idempotency-Key': idempotencyKey });
    // Теперь этот вызов с 3 аргументами работает корректно
    return this.api.post<Order>('/orders', { event_id: eventId, quantity }, headers);
  }

  getMyOrders(): Observable<Order[]> {
    return this.api.get<Order[]>('/me/orders');
  }
}