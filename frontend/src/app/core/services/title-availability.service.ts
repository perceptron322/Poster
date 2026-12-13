import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, BehaviorSubject, of } from 'rxjs';
import { map, catchError, shareReplay } from 'rxjs/operators';
import { BloomFilter } from '../utils/bloom-filter';
import { environment } from '../../../environments/environment';

interface BloomFilterState {
  num_bits: number;
  num_hashes: number;
  bits_base64: string;
}

@Injectable({ providedIn: 'root' })
export class TitleAvailabilityService {
  private http = inject(HttpClient);
  private filter$ = new BehaviorSubject<BloomFilter | null>(null);

  loadFilter(): Observable<BloomFilter | null> {
    if (this.filter$.value) {
      return of(this.filter$.value);
    }

    return this.http.get<BloomFilterState>(`${environment.apiUrl}/events/title-bloom`).pipe(
      map(state => {
        const filter = BloomFilter.fromBase64(state.num_bits, state.num_hashes, state.bits_base64);
        this.filter$.next(filter);
        console.log(`✅ Фильтр названий загружен: ${state.num_bits} бит, ${state.num_hashes} хешей`);
        return filter;
      }),
      catchError(err => {
        console.error('Не удалось загрузить фильтр названий:', err);
        return of(null);
      }),
      shareReplay(1)
    );
  }

  checkTitle(title: string): 'taken' | 'available' | 'unknown' {
    const filter = this.filter$.value;
    if (!filter) return 'unknown';

    // 🔥 Нормализация ДОЛЖНА совпадать с Go!
    const normalized = title.trim().toLowerCase().replace(/\s+/g, ' ');
    return filter.mightContain(normalized) ? 'taken' : 'available';
  }
}