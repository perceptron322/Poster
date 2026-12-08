import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, tap } from 'rxjs';
import { ApiService } from './api.service';

export interface User {
  id: number;
  name: string;
  email: string;
  role: 'guest' | 'customer' | 'organizer';
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private currentUserSubject = new BehaviorSubject<User | null>(null);
  public currentUser$ = this.currentUserSubject.asObservable();

  constructor(private api: ApiService) {}

  login(email: string, password: string): Observable<User> {
    return this.api.post<User>('/auth/login', { email, password }).pipe(
      tap(user => this.currentUserSubject.next(user))
    );
  }

  register(name: string, email: string, password: string): Observable<User> {
    return this.api.post<User>('/auth/register', { name, email, password }).pipe(
      tap(user => this.currentUserSubject.next(user))
    );
  }

  logout(): Observable<void> {
    return this.api.post<void>('/auth/logout').pipe(
      tap(() => this.currentUserSubject.next(null))
    );
  }

  fetchCurrentUser(): Observable<User> {
    return this.api.get<User>('/me').pipe(
      tap(user => this.currentUserSubject.next(user))
    );
  }
}