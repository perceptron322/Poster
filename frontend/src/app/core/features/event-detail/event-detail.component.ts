import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { EventService, Event, EventPage } from '../../services/event.service';
import { OrderService } from '../../services/order.service';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-event-detail',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <div class="container">
      @if (event) {
        <div class="header">
          <img 
            [src]="getImageUrl(event.cover)" 
            (error)="onImageError($event)"
            [alt]="event.title" 
            class="cover-large" 
          />
          <div class="meta">
            <h1>{{ event.title }}</h1>
            <p class="date">{{ event.starts_at | date:'dd MMMM yyyy, HH:mm' }}</p>
            <p class="location">{{ event.location.name }}, {{ event.location.address }}</p>
            <p class="price">{{ event.ticket_price }} ₽</p>
            <p class="available">Доступно билетов: {{ event.available }}</p>
            
            @if (currentUser) {
              <button (click)="buyTicket()" [disabled]="isPurchasing || event.available === 0" class="btn-buy">
                {{ isPurchasing ? 'Оформление...' : 'Купить билет' }}
              </button>
            } @else {
              <p class="prompt">Для покупки необходимо <a routerLink="/login">войти</a>.</p>
            }
          </div>
        </div>

        <div class="content">
          <h2>О мероприятии</h2>
          <p>{{ event.description }}</p>
          
          @if (page) {
            @if (page.summary) {
              <div class="summary">
                <h3>Детали</h3>
                <p>{{ page.summary }}</p>
              </div>
            }
            @if (page.rating && page.rating.count > 0) {
              <div class="rating">
                <h3>Рейтинг: {{ page.rating.avg }} / 5 ({{ page.rating.count }} отзывов)</h3>
              </div>
            }
          } @else {
            <p style="color: #666; font-style: italic;">Страница мероприятия еще не заполнена организатором.</p>
          }
        </div>
      } @else {
        <p>Загрузка мероприятия или мероприятие не найдено...</p>
      }
    </div>
  `,
  styles: [`
    .container { max-width: 1000px; margin: 0 auto; padding: 24px; font-family: sans-serif; }
    .header { display: flex; gap: 32px; margin-bottom: 32px; flex-wrap: wrap; }
    .cover-large { width: 100%; max-width: 400px; height: 300px; object-fit: cover; border-radius: 12px; background: #f0f0f0; }
    .meta h1 { margin-top: 0; }
    .price { font-size: 1.8em; font-weight: bold; color: #2e7d32; margin: 16px 0; }
    .btn-buy { padding: 14px 28px; font-size: 1.1em; background: #d32f2f; color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: bold; }
    .btn-buy:disabled { background: #ccc; cursor: not-allowed; }
    .prompt { background: #fff3e0; padding: 12px; border-radius: 6px; }
  `]
})
export class EventDetailComponent implements OnInit {
  event: Event | null = null;
  page: EventPage | null = null;
  currentUser: any = null;
  isPurchasing = false;
  
  private readonly fallbackImage = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='300'%3E%3Crect width='100%25' height='100%25' fill='%23e0e0e0'/%3E%3Ctext x='50%25' y='50%25' dominant-baseline='middle' text-anchor='middle' font-family='sans-serif' font-size='16' fill='%23757575'%3EНет изображения%3C/text%3E%3C/svg%3E";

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
      next: (data) => this.event = data,
      error: () => console.error('Ошибка загрузки мероприятия')
    });

    this.eventService.getEventPage(id).subscribe({
      next: (data) => this.page = data,
      error: () => { this.page = null; }
    });
  }

  getImageUrl(cover: string | undefined): string {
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