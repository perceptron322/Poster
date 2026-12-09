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
  imports: [CommonModule, TuiButton, TuiBadge /*, ваши пайпы */],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (isLoading) {
      <article class="event-card skeleton"></article>
    } @else if (event) {
      <article class="event-card" [class.status-published]="event['status'] === 'published'" [class.status-cancelled]="event['status'] === 'cancelled'">
        <div class="card-header">
          <span tuiBadge [appearance]="statusAppearance" size="s">{{ statusLabel }}</span>
          <span class="tickets-count">
            <span class="icon">🎟️</span>
            {{ event.available }} / {{ event.location.capacity || 0 }} мест
          </span>
        </div>
        
        <h3 class="event-title">{{ event.title }}</h3>
        
        <div class="event-meta">
          <div class="meta-row">
            <span class="icon">📅</span>
            <span>{{ event.starts_at | date:'dd MMM yyyy, HH:mm' }}</span>
          </div>
          <div class="meta-row">
            <span class="icon">💰</span>
            <span class="price">от {{ event.ticket_price }} ₽</span>
          </div>
        </div>

        <div class="card-actions">
          <button tuiButton size="s" appearance="primary" (click)="edit.emit()">
            ✏️ Изменить
          </button>
          <button tuiButton size="s" appearance="flat" (click)="viewOrders.emit()">
            📊 Заказы
          </button>
          @if (event['status'] !== 'cancelled') {
            <button tuiButton size="s" appearance="destructive" (click)="cancel.emit()" class="btn-danger">
              Отменить
            </button>
          }
        </div>
      </article>
    }
  `,
  styles: [`
    .event-card {
      background: white;
      border-radius: 16px;
      padding: 24px;
      display: flex;
      flex-direction: column;
      gap: 16px;
      border: 1px solid #e2e8f0;
      transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
      position: relative;
      overflow: hidden;

      &::before {
        content: '';
        position: absolute;
        top: 0; left: 0; right: 0;
        height: 4px;
        background: #94a3b8;
        transition: background 0.2s ease;
      }

      &.status-published::before { background: #10b981; }
      &.status-cancelled::before { background: #ef4444; }

      &:hover {
        box-shadow: 0 12px 24px -8px rgba(0, 0, 0, 0.1);
        transform: translateY(-4px);
        border-color: #cbd5e1;
      }

      &.skeleton {
        height: 220px;
        background: linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%);
        background-size: 200% 100%;
        animation: shimmer 1.5s infinite;
      }
    }

    .card-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    .status-badge {
      padding: 4px 12px;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;

      &.badge-success { background: #d1fae5; color: #065f46; }
      &.badge-error { background: #fee2e2; color: #991b1b; }
      &.badge-primary { background: #e0e7ff; color: #3730a3; }
    }

    .tickets-count {
      font-size: 0.875rem;
      color: #64748b;
      font-weight: 500;
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .event-title {
      margin: 0;
      font-size: 1.125rem;
      font-weight: 600;
      color: #0f172a;
      line-height: 1.4;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .event-meta {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-top: auto;
    }

    .meta-row {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 0.875rem;
      color: #475569;
      
      .price {
        font-weight: 700;
        color: #0f172a;
        font-size: 1rem;
      }
    }

    .card-actions {
      display: flex;
      gap: 8px;
      margin-top: 16px;
      padding-top: 16px;
      border-top: 1px solid #f1f5f9;
    }

    .btn-danger {
      color: #ef4444;
      &:hover { background: #fef2f2; }
    }

    @keyframes shimmer {
      0% { background-position: 200% 0; }
      100% { background-position: -200% 0; }
    }
  `]
})
export class MyEventCardComponent {
  @Input() event?: EventModel | null;
  @Input() isLoading = false;
  @Output() edit = new EventEmitter<void>();
  @Output() cancel = new EventEmitter<void>();
  @Output() viewOrders = new EventEmitter<void>();

  get statusLabel(): string {
    switch(this.event?.['status']) {
      case 'published': return 'Опубликовано';
      case 'cancelled': return 'Отменено';
      default: return 'Черновик';
    }
  }

  get statusAppearance(): 'success' | 'error' | 'primary' {
    switch(this.event?.['status']) {
      case 'published': return 'success';
      case 'cancelled': return 'error';
      default: return 'primary';
    }
  }

  get statusBadgeClass(): string {
    switch(this.event?.['status']) {
      case 'published': return 'badge-success';
      case 'cancelled': return 'badge-error';
      default: return 'badge-primary';
    }
  }
}