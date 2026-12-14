import { Component, OnInit, ChangeDetectionStrategy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { EventCardComponent, EventDto } from '../../components/event-card/event-card.component';
import { EmptyStateComponent } from '../../../../../shared/components/empty-state/empty-state.component';
// Импортируйте ваш сервис событий
// import { EventService } from '../../services/event.service';

@Component({
  selector: 'app-event-list-page',
  standalone: true,
  imports: [CommonModule, EventCardComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page-container">
      <h1 class="page-title">Афиша мероприятий</h1>
      
      <!-- Сетка карточек -->
      <div class="events-grid">
        @if (isLoading()) {
          @for (item of [1, 2, 3, 4, 5, 6]; track item) {
            <app-event-card [isLoading]="true"></app-event-card>
          }
        } @else if (events().length > 0) {
          @for (event of events(); track event.id) {
            <app-event-card [event]="event"></app-event-card>
          }
        } @else {
          <!-- Empty State во всю ширину сетки -->
          <div style="grid-column: 1 / -1;">
            <app-empty-state 
              title="Пока нет мероприятий" 
              description="Мы активно добавляем новые события. Загляните к нам через пару дней!"
              buttonText="Обновить страницу"
              (action)="loadEvents()">
            </app-empty-state>
          </div>
        }
      </div>
    </div>
  `,
  styles: [`
    .page-container { max-width: 1200px; margin: 0 auto; padding: 32px 16px; }
    .page-title { margin-bottom: 24px; font-size: 2rem; }
    .events-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      gap: 24px; /* Единый отступ */
    }
  `]
})
export class EventListPage implements OnInit {
  // В реальном проекте используйте signal или Observable от сервиса
  protected readonly events = signal<EventDto[]>([]);
  protected readonly isLoading = signal(true);

  ngOnInit() {
    this.loadEvents();
  }

  loadEvents() {
    this.isLoading.set(true);
    // Имитация запроса к API
    setTimeout(() => {
      this.events.set([
        {
          id: '1',
          title: 'Вечер джаза в сердце города',
          cover: 'https://images.unsplash.com/photo-1511192336575-5a79af67a629?auto=format&fit=crop&w=800&q=80',
          startsAt: '2026-12-25T19:00:00Z',
          ticketPrice: '1500.00',
          ageLimit: 18,
          isHit: true
        },
        // ... еще данные
      ]);
      this.isLoading.set(false);
    }, 1500); // 1.5 секунды искусственной задержки, чтобы увидеть скелетон
  }
}