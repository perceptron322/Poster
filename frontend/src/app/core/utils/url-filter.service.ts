import { Injectable, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class UrlFilterService {
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  // Читаем текущие параметры как Signal (реактивно)
  readonly filters = toSignal(
    this.route.queryParams.pipe(
      map(params => ({
        genre: params['genre'] || null,
        date: params['date'] || null,
        city: params['city'] || null
      }))
    ),
    { initialValue: { genre: null, date: null, city: null } }
  );

  // Обновляем URL без перезагрузки страницы
  updateFilter(key: 'genre' | 'date' | 'city', value: string | null) {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { [key]: value },
      queryParamsHandling: 'merge', // Сохраняем другие параметры
    });
  }

  clearFilters() {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {},
    });
  }
}