import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { EventService, Event } from '../../services/event.service';
import { ImageHelper } from '../../utils/image.helper';

@Component({
  selector: 'app-event-list',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <div class="container">
      <h2 style="font-family: sans-serif;">Афиша мероприятий</h2>
      
      @if (loading) { <p>Загрузка...</p> }
      @if (!loading && events.length === 0) { 
        <p style="color: #666;">Мероприятий пока нет.</p> 
      }
      
      <div class="event-grid">
        @for (event of events; track event.id) {
          <div class="event-card">
            <img 
              [src]="getImageUrl(event.cover)" 
              (error)="onImageError($event)"
              [alt]="event.title" 
              class="cover" 
            />
            <div class="info">
              <h3>{{ event.title }}</h3>
              <p class="date">{{ event.starts_at | date:'dd MMMM yyyy, HH:mm' }}</p>
              <p class="location">{{ event.location.name }}, {{ event.location.address }}</p>
              <p class="price">от {{ event.ticket_price }} ₽</p>
              <a [routerLink]="['/events', event.id]" class="btn">Подробнее</a>
            </div>
          </div>
        }
      </div>
    </div>
  `,
  styles: [`
    .container { max-width: 1200px; margin: 0 auto; padding: 20px; font-family: sans-serif; }
    .event-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 24px; }
    .event-card { border: 1px solid #e0e0e0; border-radius: 12px; overflow: hidden; background: white; transition: transform 0.2s; }
    .event-card:hover { transform: translateY(-4px); box-shadow: 0 8px 24px rgba(0,0,0,0.1); }
    .cover { width: 100%; height: 200px; object-fit: cover; background: #f0f0f0; }
    .info { padding: 16px; }
    .price { font-weight: bold; color: #2e7d32; font-size: 1.2em; }
    .btn { display: inline-block; margin-top: 12px; padding: 10px 20px; background: #1976d2; color: white; text-decoration: none; border-radius: 6px; text-align: center; }
  `]
})
export class EventListComponent implements OnInit {
  events: Event[] = [];
  loading = true;

  constructor(private eventService: EventService) {}

  ngOnInit() {
    this.eventService.listEvents({ limit: 20 }).subscribe({
      next: (data) => { 
        this.events = data; 
        this.loading = false; 
      },
      error: () => { this.loading = false; }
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