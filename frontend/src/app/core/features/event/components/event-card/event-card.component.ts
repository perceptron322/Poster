import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TuiSkeleton, TuiBadge } from '@taiga-ui/kit'; // Проверьте импорт для вашей версии Taiga UI
import { FormatPricePipe } from '../../../../../core/utils/format-price.pipe';
import { FormatEventDatePipe } from '../../../../../core/utils/format-date.pipe';

export interface EventDto {
  id: string;
  title: string;
  cover?: string;
  startsAt: string;
  ticketPrice: string;
  ageLimit?: number;
  isHit?: boolean;
}

@Component({
  selector: 'app-event-card',
  standalone: true,
  imports: [CommonModule, TuiSkeleton, TuiBadge, FormatPricePipe, FormatEventDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush, // Важно для производительности!
  template: `
    @if (isLoading) {
      <article class="event-card skeleton-wrapper" style="padding: 16px;">
        <div tuiSkeleton style="width: 100%; aspect-ratio: 16/9; border-radius: 8px;"></div>
        <div tuiSkeleton style="height: 24px; width: 80%;"></div>
        <div tuiSkeleton style="height: 16px; width: 60%;"></div>
        <div tuiSkeleton style="height: 20px; width: 40%; margin-top: 8px;"></div>
      </article>
    } @else if (event) {
      <article class="event-card">
        <div class="card-image-wrapper">
          <img [src]="event.cover || 'assets/placeholder-event.jpg'" [alt]="event.title" class="card-image" />
          <div class="badges-container">
            @if (event.ageLimit && event.ageLimit >= 18) {
              <span tuiBadge appearance="primary" size="s">18+</span>
            }
            @if (event.isHit) {
              <span tuiBadge appearance="accent" size="s">Хит</span>
            }
          </div>
        </div>
        
        <div class="card-content" style="padding: 16px;">
          <h3 class="card-title">{{ event.title }}</h3>
          <p class="card-date">{{ event.startsAt | formatEventDate }}</p>
          <div class="card-footer">
            <span class="card-price">{{ event.ticketPrice | formatPrice }}</span>
            <button tuiButton size="s" appearance="primary">Купить</button>
          </div>
        </div>
      </article>
    }
  `,
  styles: [`
    .card-image-wrapper { position: relative; }
    .card-image { width: 100%; aspect-ratio: 16/9; object-fit: cover; display: block; }
    .badges-container { 
      position: absolute; top: 8px; left: 8px; 
      display: flex; gap: 8px; 
    }
    .card-title { margin: 0 0 8px 0; font-size: 1.125rem; font-weight: 600; }
    .card-date { margin: 0 0 16px 0; color: var(--text-secondary); font-size: 0.875rem; }
    .card-footer { display: flex; justify-content: space-between; align-items: center; }
    .card-price { font-size: 1.25rem; font-weight: 700; color: var(--text-primary); }
  `]
})
export class EventCardComponent {
  @Input() event?: EventDto | null;
  @Input() isLoading = false;
}