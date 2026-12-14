import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, BehaviorSubject, of } from 'rxjs';
import { map, catchError, shareReplay } from 'rxjs/operators'; // 🔥 Добавлен map
import { BloomFilter } from '../utils/bloom-filter';
import { environment } from '../../../environments/environment';

interface BloomFilterState {
  num_bits: number;
  num_hashes: number;
  bits_base64: string;
  false_positive_rate?: number;
}

@Injectable({ providedIn: 'root' })
export class EmailAvailabilityService {
  private http = inject(HttpClient);
  private filter$ = new BehaviorSubject<BloomFilter | null>(null);

  /**
   * Загружает фильтр Блума с бэкенда.
   * Повторные вызовы возвращают кэшированный Observable.
   */
  loadFilter(): Observable<BloomFilter | null> {
    // Если фильтр уже загружен, возвращаем его сразу
    if (this.filter$.value) {
      return of(this.filter$.value);
    }

    return this.http.get<BloomFilterState>(`${environment.apiUrl}/auth/email-bloom`).pipe(
      // 🔥 ИСПРАВЛЕНИЕ: используем map вместо tap, чтобы преобразовать тип
      map(state => {
        const filter = BloomFilter.fromBase64(state.num_bits, state.num_hashes, state.bits_base64);
        
        // Сохраняем в BehaviorSubject для кэширования
        this.filter$.next(filter);
        
        console.log(
          `✅ Фильтр Блума загружен: ${state.num_bits} бит, ${state.num_hashes} хешей, ` +
          `вероятность ложной тревоги ≈ ${(state.false_positive_rate ?? 0.01 * 100).toFixed(2)}%`
        );
        
        // Возвращаем сам объект фильтра, чтобы тип Observable совпадал с сигнатурой
        return filter; 
      }),
      catchError(err => {
        console.error('Не удалось загрузить фильтр Блума:', err);
        return of(null);
      }),
      shareReplay(1) // Кэшируем последний результат для всех подписчиков
    );
  }

  /**
   * Проверяет, занят ли email.
   * @returns 'taken' — email, вероятно, занят
   *          'available' — email точно свободен
   *          'unknown' — фильтр не загружен, нужно спросить сервер
   */
  checkEmail(email: string): 'taken' | 'available' | 'unknown' {
    const filter = this.filter$.value;
    if (!filter) return 'unknown';

    // Нормализуем email для консистентности с бэкендом
    const normalized = email.trim().toLowerCase();
    return filter.mightContain(normalized) ? 'taken' : 'available';
  }
}