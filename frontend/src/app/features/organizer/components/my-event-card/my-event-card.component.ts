import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TuiButton } from '@taiga-ui/core';
import { TuiBadge } from '@taiga-ui/kit';
// 🔥 ВАЖНО: Импортируем Event (snake_case), а не EventDto (camelCase)
import { EventModel } from '../../../../core/services/event.service'; 
import { FormatEventDatePipe } from '../../../../core/utils/format-date.pipe';
import { FormatPricePipe } from '../../../../core/utils/format-price.pipe';

@Component({
  selector: 'app-my-event-card',
  standalone: true,
  imports: [CommonModule, TuiButton, TuiBadge, FormatEventDatePipe, FormatPricePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (isLoading) {
      <article class="event-card skeleton"></article>
    } @else if (event) {
      <article class="event-card">
        <div class="card-header">
          <span tuiBadge [appearance]="statusAppearance">{{ statusLabel }}</span>
          <!-- 🔥 ИЗМЕНЕНО: отображаем "Осталось / Всего" -->
          <span class="tickets-count">{{ event.available }} / {{ event.location.capacity || 0 }} мест</span>
        </div>
        <h3 class="event-title">{{ event.title }}</h3>
        <p class="event-date">{{ event.starts_at | formatEventDate }}</p>
        <p class="event-price">от {{ event.ticket_price | formatPrice }}</p>
        <div class="card-actions">
          <button tuiButton size="s" appearance="secondary" (click)="edit.emit()">Редактировать</button>
          <button tuiButton size="s" appearance="outline" (click)="viewOrders.emit()">Заказы</button>
          @if (event.status !== 'cancelled') {
            <button tuiButton size="s" appearance="flat" (click)="cancel.emit()">Отменить</button>
          }
        </div>
      </article>
    }
  `,
  styles: [`
    .event-card { background: white; border-radius: 12px; padding: 20px; display: flex; flex-direction: column; gap: 12px; transition: all 0.2s; }
    .event-card:hover { box-shadow: 0 8px 24px rgba(0,0,0,0.08); transform: translateY(-2px); }
    .event-card.skeleton { height: 200px; background: #f0f0f0; }
    .card-header { display: flex; justify-content: space-between; align-items: center; }
    .tickets-count { font-size: 13px; color: var(--text-secondary); }
    .event-title { margin: 0; font-size: 1.125rem; font-weight: 600; }
    .event-date, .event-price { margin: 0; color: var(--text-secondary); font-size: 14px; }
    .event-price { font-weight: 600; color: var(--text-primary); }
    .card-actions { display: flex; gap: 8px; margin-top: auto; padding-top: 12px; border-top: 1px solid var(--bg-elevated); }
  `]
})
export class MyEventCardComponent {
  // 🔥 ВАЖНО: Тип Event, а не EventDto
  @Input() event?: EventModel | null;
  @Input() isLoading = false;
  @Output() edit = new EventEmitter<void>();
  @Output() cancel = new EventEmitter<void>();
  @Output() viewOrders = new EventEmitter<void>();

  get statusLabel(): string {
    switch (this.event?.['status']) {
      case 'published': return 'Опубликовано';
      case 'cancelled': return 'Отменено';
      default: return 'Черновик';
    }
  }

  get statusAppearance(): string {
    switch (this.event?.['status']) {
      case 'published': return 'success';
      case 'cancelled': return 'error';
      default: return 'primary';
    }
  }
}