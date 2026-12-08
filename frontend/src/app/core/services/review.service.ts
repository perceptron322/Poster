import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';

export interface Review { id: string; event_id: number; user_id: number; rating: number; text?: string; created_at: string; }
export interface ReviewInput { rating: number; text?: string; }

@Injectable({ providedIn: 'root' })
export class ReviewService {
  constructor(private api: ApiService) {}
  getReviews(eventId: number, params?: any): Observable<Review[]> { return this.api.get<Review[]>(`/events/${eventId}/reviews`, params); }
  addReview(eventId: number, review: ReviewInput): Observable<Review> { return this.api.post<Review>(`/events/${eventId}/reviews`, review); }
}