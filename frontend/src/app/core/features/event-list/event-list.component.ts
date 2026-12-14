import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink, ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { EventService, EventModel, EventFilters } from '../../services/event.service';
import { ImageHelper } from '../../utils/image.helper';
import { EventFiltersComponent } from './event-filters.component';

@Component({
  selector: 'app-event-list',
  standalone: true,
  imports: [CommonModule, RouterLink, EventFiltersComponent],
  template: `
    <div class="container">
      <div class="page-header">
        <h1 class="page-title">Афиша мероприятий</h1>
        <p class="page-subtitle">Найдите лучшие концерты, спектакли и выставки в вашем городе</p>
      </div>

      <!-- Фильтры -->
      <app-event-filters
        [locations]="locations"
        (filtersChange)="onFiltersChange($event)"
      ></app-event-filters>

      <!-- Информация о результатах -->
      @if (!loading && events.length > 0) {
        <div class="results-info">
          <span>Найдено мероприятий: <strong>{{ events.length }}</strong></span>
        </div>
      }

      @if (loading) {
        <div class="skeleton-grid">
          @for (item of [1, 2, 3, 4, 5, 6]; track item) {
            <div class="card skeleton-card">
              <div class="skeleton-image"></div>
              <div class="skeleton-content">
                <div class="skeleton-line skeleton-title"></div>
                <div class="skeleton-line skeleton-date"></div>
                <div class="skeleton-line skeleton-location"></div>
                <div class="skeleton-line skeleton-price"></div>
              </div>
            </div>
          }
        </div>
      } @else if (events.length === 0) {
        <div class="empty-state">
          <div class="empty-icon">🔍</div>
          <h3>Мероприятия не найдены</h3>
          <p>Попробуйте изменить параметры поиска или сбросить фильтры</p>
          <button class="btn" (click)="resetFilters()">Сбросить фильтры</button>
        </div>
      } @else {
        <div class="event-grid">
          @for (event of events; track event.id) {
            <a [routerLink]="['/events', event.id]" class="event-card card">
              <div class="card-image-wrapper">
                <img
                  [src]="getImageUrl(event.cover)"
                  (error)="onImageError($event)"
                  [alt]="event.title"
                  class="card-image"
                  loading="lazy"
                />
                <span class="card-badge">{{ event.type | titlecase }}</span>
              </div>
              <div class="card-content">
                <h3 class="card-title">{{ event.title }}</h3>
                <div class="card-meta">
                  <div class="meta-item">
                    <span class="meta-icon">📅</span>
                    <span>{{ event.starts_at | date:'dd MMMM yyyy, HH:mm' }}</span>
                  </div>
                  <div class="meta-item">
                    <span class="meta-icon">📍</span>
                    <span>{{ event.location.name }}</span>
                  </div>
                </div>
                <div class="card-footer">
                  <span class="price">от {{ event.ticket_price }} ₽</span>
                  <span class="btn-text">Купить билет →</span>
                </div>
              </div>
            </a>
          }
        </div>
      }
    </div>
  `,
  styleUrls: ['./event-list.component.scss']
})
export class EventListComponent implements OnInit, OnDestroy {
  events: EventModel[] = [];
  locations: { id: number; name: string }[] = [];
  loading = true;
  currentFilters: EventFilters = {};
  private routeSub?: Subscription;

  constructor(
    private eventService: EventService,
    private route: ActivatedRoute,
    private router: Router
  ) {}

  ngOnInit() {
    // Загружаем список локаций для фильтра
    this.loadLocations();

    // Читаем параметры из URL при первой загрузке
    this.routeSub = this.route.queryParams.subscribe(params => {
      this.currentFilters = this.parseFiltersFromUrl(params);
      this.loadEvents();
    });
  }

  ngOnDestroy() {
    this.routeSub?.unsubscribe();
  }

  onFiltersChange(filters: EventFilters) {
    this.currentFilters = filters;
    this.updateUrl(filters);
    this.loadEvents();
  }

  resetFilters() {
    this.currentFilters = {};
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {},
      replaceUrl: true
    });
    this.loadEvents();
  }

  private loadEvents() {
    this.loading = true;
    this.eventService.listEvents(this.currentFilters).subscribe({
      next: (data) => {
        this.events = data;
        this.loading = false;
      },
      error: () => {
        this.loading = false;
      }
    });
  }

  private loadLocations() {
    // Загружаем список локаций (можно добавить отдельный endpoint)
    // Пока используем заглушку - реальные локации придут с бэкенда
    this.locations = [
      { id: 1, name: 'Концертный зал "Октябрьский"' },
      { id: 2, name: 'Театр им. Пушкина' },
      { id: 3, name: 'Выставочный центр' },
      { id: 4, name: 'Стадион "Динамо"' }
    ];
  }

  private parseFiltersFromUrl(params: any): EventFilters {
    const filters: EventFilters = {};

    if (params['search']) filters.search = params['search'];
    if (params['type']) filters.type = params['type'];
    if (params['date_from']) filters.dateFrom = params['date_from'];
    if (params['date_to']) filters.dateTo = params['date_to'];
    if (params['price_min']) filters.priceMin = Number(params['price_min']);
    if (params['price_max']) filters.priceMax = Number(params['price_max']);
    if (params['location_id']) filters.locationId = Number(params['location_id']);
    if (params['genre']) filters.genre = params['genre'];
    if (params['sort_by']) filters.sortBy = params['sort_by'] as any;
    if (params['sort_order']) filters.sortOrder = params['sort_order'] as any;

    return filters;
  }

  private updateUrl(filters: EventFilters) {
    const queryParams: any = {};

    if (filters.search) queryParams['search'] = filters.search;
    if (filters.type) queryParams['type'] = filters.type;
    if (filters.dateFrom) queryParams['date_from'] = filters.dateFrom;
    if (filters.dateTo) queryParams['date_to'] = filters.dateTo;
    if (filters.priceMin !== undefined) queryParams['price_min'] = filters.priceMin;
    if (filters.priceMax !== undefined) queryParams['price_max'] = filters.priceMax;
    if (filters.locationId) queryParams['location_id'] = filters.locationId;
    if (filters.genre) queryParams['genre'] = filters.genre;
    if (filters.sortBy) queryParams['sort_by'] = filters.sortBy;
    if (filters.sortOrder) queryParams['sort_order'] = filters.sortOrder;

    this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      replaceUrl: true
    });
  }

  getImageUrl(cover: string | undefined | null): string {
    return ImageHelper.getImageUrl(cover);
  }

  onImageError(e: any) {
    const img = e.target as HTMLImageElement;
    img.src = ImageHelper.getFallbackImage();
  }
}