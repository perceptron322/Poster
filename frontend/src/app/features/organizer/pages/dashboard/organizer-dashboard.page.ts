import { Component, inject, OnInit, ChangeDetectionStrategy, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { TuiButton, TuiNotificationService } from '@taiga-ui/core';
import { EventService, EventModel } from '../../../../core/services/event.service';
import { MyEventCardComponent } from '../../components/my-event-card/my-event-card.component';

@Component({
  selector: 'app-organizer-dashboard',
  standalone: true,
  imports: [CommonModule, RouterLink, TuiButton, MyEventCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dashboard-container">
      <!-- Шапка с градиентом -->
      <header class="dashboard-header">
        <div class="header-content">
          <h1>Кабинет организатора</h1>
          <p class="subtitle">Управляйте мероприятиями, отслеживайте продажи и создавайте новые события</p>
        </div>
        <a routerLink="/organizer/events/create" tuiButton appearance="primary" size="m" class="create-btn">
          <span>✨</span> Создать мероприятие
        </a>
      </header>

      <!-- Блок статистики -->
      @if (!isLoading()) {
        <div class="stats-grid">
          <div class="stat-card">
            <div class="stat-icon">📅</div>
            <div class="stat-info">
              <span class="stat-value">{{ events().length }}</span>
              <span class="stat-label">Всего мероприятий</span>
            </div>
          </div>
          <div class="stat-card active">
            <div class="stat-icon">🔥</div>
            <div class="stat-info">
              <span class="stat-value">{{ activeEventsCount() }}</span>
              <span class="stat-label">Активных сейчас</span>
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-icon">🎟️</div>
            <div class="stat-info">
              <span class="stat-value">{{ totalAvailableTickets() }}</span>
              <span class="stat-label">Доступно билетов</span>
            </div>
          </div>
        </div>
      }

      <!-- Список мероприятий -->
      <section class="events-section">
        <div class="section-header">
          <h2>Мои мероприятия</h2>
        </div>

        @if (isLoading()) {
          <div class="events-grid">
            @for (i of [1, 2, 3]; track i) {
              <app-my-event-card [isLoading]="true" />
            }
          </div>
        } @else if (events().length > 0) {
          <div class="events-grid">
            @for (event of events(); track event.id) {
              <app-my-event-card 
                [event]="event" 
                (edit)="onEdit(event.id)" 
                (cancel)="onCancel(event.id)" 
                (viewOrders)="onViewOrders(event.id)" 
              />
            }
          </div>
        } @else {
          <div class="empty-state">
            <div class="empty-icon">🎭</div>
            <h3>У вас пока нет мероприятий</h3>
            <p>Создайте первое мероприятие, чтобы начать продавать билеты и собирать аудиторию.</p>
            <a routerLink="/organizer/events/create" tuiButton appearance="primary" size="m">Создать мероприятие</a>
          </div>
        }
      </section>
    </div>
  `,
  styleUrls: ['./organizer-dashboard.page.scss']
})
export class OrganizerDashboardPage implements OnInit {
  private eventService = inject(EventService);
  private router = inject(Router);
  private alerts = inject(TuiNotificationService);

  protected readonly events = signal<EventModel[]>([]);
  protected readonly isLoading = signal(true);

  // Вычисляемая статистика
  protected readonly activeEventsCount = computed(() => 
    this.events().filter(e => e['status'] === 'published').length
  );
  
  protected readonly totalAvailableTickets = computed(() => 
    this.events().reduce((sum, e) => sum + (e.available || 0), 0)
  );

  ngOnInit() { this.loadEvents(); }

  private loadEvents() {
    this.isLoading.set(true);
    this.eventService.getMyEvents().subscribe({
      next: (events) => { this.events.set(events); this.isLoading.set(false); },
      error: () => {
        this.isLoading.set(false);
        this.alerts.open('Ошибка загрузки мероприятий', { appearance: 'error' }).subscribe();
      }
    });
  }

  onEdit(id: number) { this.router.navigate(['/organizer/events', id, 'edit']); }
  onViewOrders(id: number) { this.router.navigate(['/organizer/events', id, 'orders']); }
  
  onCancel(id: number) {
    if (confirm('Вы уверены, что хотите отменить мероприятие? Все купленные билеты будут автоматически возвращены.')) {
      this.eventService.cancelEvent(id).subscribe({
        next: () => {
          this.alerts.open('Мероприятие успешно отменено', { appearance: 'success' }).subscribe();
          this.loadEvents();
        },
        error: () => this.alerts.open('Ошибка при отмене', { appearance: 'error' }).subscribe()
      });
    }
  }
}