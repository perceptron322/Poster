import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, tap, catchError, of } from 'rxjs';
import { ApiService } from './api.service';

export interface User {
  id: number;
  name: string;
  email: string;
  role: 'guest' | 'customer' | 'organizer';
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly USER_KEY = 'poster_current_user';
  private readonly TOKEN_KEY = 'poster_auth_token'; // Если бэкенд возвращает токен

  // 1. Инициализируем Subject данными из localStorage (если они там есть)
  private currentUserSubject = new BehaviorSubject<User | null>(this.getUserFromStorage());
  public currentUser$ = this.currentUserSubject.asObservable();

  constructor(private api: ApiService) {
    // Опционально: при старте приложения можно проверить валидность сессии на бэкенде
    // if (this.currentUserSubject.value) {
    //   this.fetchCurrentUser().subscribe();
    // }
  }

  // --- Вспомогательные методы для работы с хранилищем ---

  private getUserFromStorage(): User | null {
    const userData = localStorage.getItem(this.USER_KEY);
    return userData ? JSON.parse(userData) : null;
  }

  private saveToStorage(user: User, token?: string): void {
    localStorage.setItem(this.USER_KEY, JSON.stringify(user));
    if (token) {
      localStorage.setItem(this.TOKEN_KEY, token);
    }
  }

  private clearStorage(): void {
    localStorage.removeItem(this.USER_KEY);
    localStorage.removeItem(this.TOKEN_KEY);
  }

  // --- Основные методы ---

  login(email: string, password: string): Observable<User> {
    return this.api.post<User>('/auth/login', { email, password }).pipe(
      tap(user => {
        // ВАЖНО: Если ваш бэкенд возвращает объект вида { user: User, token: string },
        // измените тип возвращаемого значения и сохраняйте token: this.saveToStorage(response.user, response.token)
        this.saveToStorage(user); 
        this.currentUserSubject.next(user);
      })
    );
  }

  register(name: string, email: string, password: string): Observable<User> {
    return this.api.post<User>('/auth/register', { name, email, password }).pipe(
      tap(user => {
        this.saveToStorage(user);
        this.currentUserSubject.next(user);
      })
    );
  }

  logout(): Observable<void> {
    // 1. Сначала очищаем состояние на фронтенде, чтобы UI мгновенно отреагировал
    this.clearStorage();
    this.currentUserSubject.next(null);
    
    // 2. Затем сообщаем бэкенду (catchError нужен, чтобы ошибка бэкенда не помешала выходу)
    return this.api.post<void>('/auth/logout').pipe(
      catchError(() => of(undefined)) 
    );
  }

  fetchCurrentUser(): Observable<User> {
    return this.api.get<User>('/me').pipe(
      tap(user => {
        this.saveToStorage(user);
        this.currentUserSubject.next(user);
      })
    );
  }
}