import { Component, inject, OnInit, ChangeDetectionStrategy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { TuiButton, TuiNotificationService } from '@taiga-ui/core';
// TuiTitle — только если реально есть в @taiga-ui/core, иначе уберите
import { EventService, EventModel } from '../../../../core/services/event.service';
import { MyEventCardComponent } from '../../components/my-event-card/my-event-card.component';
import { EmptyStateComponent } from '../../../../shared/components/empty-state/empty-state.component';

@Component({
  selector: 'app-organizer-dashboard',
  standalone: true,
  imports: [CommonModule, RouterLink, TuiButton, MyEventCardComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dashboard-container">
      <header class="dashboard-header">
        <div>
          <h1>Кабинет организатора</h1>
          <p class="subtitle">Управляйте мероприятиями и продажами</p>
        </div>
        <a routerLink="/organizer/events/create" tuiButton appearance="primary" size="m">+ Создать мероприятие</a>
      </header>

      <section class="events-section">
        <h2>Мои мероприятия</h2>
        @if (isLoading()) {
          <div class="events-grid">@for (i of [1,2,3]; track i) { <app-my-event-card [isLoading]="true" /> }</div>
        } @else if (events().length > 0) {
          <div class="events-grid">
            @for (event of events(); track event.id) {
              <app-my-event-card [event]="event" (edit)="onEdit(event.id)" (cancel)="onCancel(event.id)" (viewOrders)="onViewOrders(event.id)" />
            }
          </div>
        } @else {
          <app-empty-state title="У вас пока нет мероприятий" description="Создайте первое мероприятие, чтобы начать продавать билеты." buttonText="Создать мероприятие" (action)="navigateToCreate()" />
        }
      </section>
    </div>
  `,
  styles: [`
    .dashboard-container { max-width: 1200px; margin: 0 auto; padding: 32px 16px; }
    .dashboard-header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 32px; gap: 16px; flex-wrap: wrap; }
    .subtitle { color: var(--text-secondary); margin: 4px 0 0 0; }
    .events-section { margin-top: 32px; }
    .events-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 20px; margin-top: 16px; }
  `]
})
export class OrganizerDashboardPage implements OnInit {
  private eventService = inject(EventService);
  private router = inject(Router);
  private alerts = inject(TuiNotificationService);

  protected readonly events = signal<EventModel[]>([]); 
  protected readonly isLoading = signal(true);

  ngOnInit() { this.loadEvents(); }

  private loadEvents() {
    this.isLoading.set(true);
    this.eventService.getMyEvents().subscribe({
      next: (events) => { this.events.set(events); this.isLoading.set(false); },
      error: () => {
        this.isLoading.set(false);
        this.alerts.open('Ошибка загрузки', { appearance: 'error' }).subscribe();
      }
    });
  }

  onEdit(id: number) { this.router.navigate(['/organizer/events', id, 'edit']); }
  onViewOrders(id: number) { this.router.navigate(['/organizer/events', id, 'orders']); }
  navigateToCreate() { this.router.navigate(['/organizer/events/create']); }

  onCancel(id: number) {
    if (confirm('Отменить мероприятие? Все билеты будут возвращены.')) {
        this.eventService.cancelEvent(id).subscribe({
        next: () => {
            this.alerts.open('Мероприятие отменено', { appearance: 'success' }).subscribe();
            this.loadEvents();
        },
        error: () => this.alerts.open('Ошибка отмены', { appearance: 'error' }).subscribe()
        });
    }
    }
}