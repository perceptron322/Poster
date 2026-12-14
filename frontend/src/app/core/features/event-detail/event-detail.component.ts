import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { EventService, EventModel, EventPage } from '../../services/event.service';
import { OrderService } from '../../services/order.service';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-event-detail',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    @if (loading) {
      <div class="container">
        <div class="skeleton-detail">
          <div class="skeleton-image-large"></div>
          <div class="skeleton-info">
            <div class="skeleton-line skeleton-title"></div>
            <div class="skeleton-line skeleton-date"></div>
            <div class="skeleton-line skeleton-location"></div>
            <div class="skeleton-line skeleton-price"></div>
            <div class="skeleton-line skeleton-btn"></div>
          </div>
        </div>
      </div>
    } @else if (event) {
      <div class="container">
        <div class="detail-layout">
          <div class="detail-media">
            <img
              [src]="getImageUrl(event.cover)"
              (error)="onImageError($event)"
              [alt]="event.title"
              class="detail-image"
            />
            @if (page && page.gallery && page.gallery.length > 0) {
              <div class="gallery">
                @for (img of page.gallery.slice(0, 3); track img) {
                  <img [src]="getImageUrl(img)" class="gallery-thumb" loading="lazy" />
                }
              </div>
            }
          </div>

          <div class="detail-info">
            <div class="info-header">
              <span class="badge">{{ event.type | titlecase }}</span>
              <h1 class="detail-title">{{ event.title }}</h1>
            </div>

            <div class="info-meta">
              <div class="meta-row">
                <span class="meta-icon">📅</span>
                <span class="meta-text">{{ event.starts_at | date:'EEEE, dd MMMM yyyy, HH:mm' }}</span>
              </div>
              <div class="meta-row">
                <span class="meta-icon">📍</span>
                <span class="meta-text">{{ event.location.name }}, {{ event.location.address }}</span>
              </div>
              <div class="meta-row">
                <span class="meta-icon">🎟️</span>
                <span class="meta-text">Доступно билетов: <strong>{{ event.available }}</strong></span>
              </div>
            </div>

            <div class="info-price">
              <span class="price-label">Цена от</span>
              <span class="price-value">{{ event.ticket_price }} ₽</span>
            </div>

            @if (currentUser) {
              <button 
                (click)="buyTicket()" 
                [disabled]="isPurchasing || event.available === 0" 
                class="btn btn-success btn-large"
              >
                @if (isPurchasing) {
                  <span class="spinner"></span> Оформление...
                } @else {
                  Купить билет
                }
              </button>
            } @else {
              <div class="auth-prompt">
                <p>Для покупки билета необходимо авторизоваться</p>
                <a routerLink="/login" class="btn">Войти в аккаунт</a>
              </div>
            }
          </div>
        </div>

        <div class="detail-content">
          <div class="content-section">
            <h2>О мероприятии</h2>
            <p class="description">{{ event.description || 'Описание скоро появится' }}</p>
          </div>

          @if (page) {
            @if (page.summary) {
              <div class="content-section">
                <h2>Детали</h2>
                <p>{{ page.summary }}</p>
              </div>
            }
            @if (page.rating && page.rating.count > 0) {
              <div class="content-section rating-section">
                <h2>Отзывы</h2>
                <div class="rating-badge">
                  <span class="rating-score">{{ page.rating.avg }}</span>
                  <span class="rating-count">{{ page.rating.count }} отзывов</span>
                </div>
              </div>
            }
          } @else {
            <div class="content-section">
              <p class="text-muted">Страница мероприятия еще не заполнена организатором.</p>
            </div>
          }
        </div>
      </div>
    } @else {
      <div class="container">
        <div class="empty-state">
          <div class="empty-icon">🔍</div>
          <h3>Мероприятие не найдено</h3>
          <p>Возможно, оно было удалено или перенесено.</p>
          <a routerLink="/" class="btn">Вернуться к афише</a>
        </div>
      </div>
    }
  `,
  styleUrls: ['./event-detail.component.scss']
})
export class EventDetailComponent implements OnInit {
  event: EventModel | null = null;
  page: EventPage | null = null;
  currentUser: any = null;
  isPurchasing = false;
  loading = true;

  private readonly fallbackImage = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='600'%3E%3Crect width='100%25' height='100%25' fill='%23f1f5f9'/%3E%3Ctext x='50%25' y='50%25' dominant-baseline='middle' text-anchor='middle' font-family='sans-serif' font-size='24' fill='%2394a3b8'%3EНет изображения%3C/text%3E%3C/svg%3E";

  constructor(
    private route: ActivatedRoute,
    private eventService: EventService,
    private orderService: OrderService,
    private authService: AuthService
  ) {}

  ngOnInit() {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    this.authService.currentUser$.subscribe(user => this.currentUser = user);

    this.eventService.getEvent(id).subscribe({
      next: (data) => { this.event = data; this.loading = false; },
      error: () => { this.loading = false; }
    });

    this.eventService.getEventPage(id).subscribe({
      next: (data) => this.page = data,
      error: () => { this.page = null; }
    });
  }

  getImageUrl(cover: string | undefined | null): string {
    if (!cover) return this.fallbackImage;
    if (cover.startsWith('http://') || cover.startsWith('https://')) return cover;
    return `http://localhost:8081/${cover}`;
  }

  onImageError(e: any) {
    const img = e.target as HTMLImageElement;
    img.src = this.fallbackImage;
  }

  buyTicket() {
    if (!this.event || !this.currentUser) return;
    this.isPurchasing = true;
    const idempotencyKey = `buy-${this.event.id}-${Date.now()}-${Math.random().toString(36).substring(2)}`;
    
    this.orderService.purchase(this.event.id, 1, idempotencyKey).subscribe({
      next: (order) => {
        this.isPurchasing = false;
        alert(`Заказ успешно создан! ID заказа: ${order.id}, Статус: ${order.status}`);
        if (this.event) this.event.available -= 1;
      },
      error: (err) => {
        this.isPurchasing = false;
        alert('Ошибка при покупке: ' + (err.error?.message || 'Неизвестная ошибка'));
      }
    });
  }
}