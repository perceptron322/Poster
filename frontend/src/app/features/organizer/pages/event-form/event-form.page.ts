// src/app/features/organizer/pages/event-form/event-form.page.ts

import { Component, inject, OnInit, ChangeDetectionStrategy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TuiButton, TuiNotificationService } from '@taiga-ui/core';
import { EventService, EventModel } from '../../../../core/services/event.service';

@Component({
  selector: 'app-event-form',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, TuiButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="form-container">
      <header class="form-header">
        <a routerLink="/organizer/dashboard" class="back-link">← Назад к дашборду</a>
        <h1>{{ isEditMode() ? 'Редактирование' : 'Создание' }} мероприятия</h1>
      </header>

      @if (isLocked()) {
        <div class="alert-warning">
          <span>⚠️</span>
          <span>Продажа билетов уже началась. Основные параметры (дата, цена, площадка) заблокированы для изменения.</span>
        </div>
      }

      <form [formGroup]="form" (ngSubmit)="onSubmit()" class="event-form">
        
        <!-- Основная информация -->
        <div class="form-card">
          <h2>📝 Основная информация</h2>
          <div class="field">
            <span>Название мероприятия</span>
            <input formControlName="title" type="text" placeholder="Например: Вечер джаза" [readonly]="isLocked()" [class.disabled-input]="isLocked()" />
          </div>
          <div class="field">
            <span>Описание</span>
            <textarea formControlName="description" placeholder="Расскажите о том, что ждет гостей..."></textarea>
          </div>
          <div class="field">
            <span>URL обложки</span>
            <input formControlName="cover" type="url" placeholder="https://example.com/image.jpg" />
          </div>
        </div>

        <!-- Детали проведения -->
        <div class="form-card">
          <h2>⚙️ Детали проведения</h2>
          <div class="form-row">
            <div class="field">
              <span>Цена билета (₽)</span>
              <input formControlName="ticketPrice" type="number" [readonly]="isLocked()" [class.disabled-input]="isLocked()" />
            </div>
            <div class="field">
              <span>Длительность (минут)</span>
              <input formControlName="durationMinutes" type="number" [readonly]="isLocked()" [class.disabled-input]="isLocked()" />
            </div>
          </div>
          <div class="form-row">
            <div class="field">
              <span>Дата и время начала</span>
              <input formControlName="startsAt" type="datetime-local" [readonly]="isLocked()" [class.disabled-input]="isLocked()" />
            </div>
            <div class="field">
              <span>ID площадки</span>
              <input formControlName="locationId" [readonly]="isLocked()" [class.disabled-input]="isLocked()" />
            </div>
          </div>
          <div class="field">
            <span>Тип мероприятия</span>
            <input formControlName="type" [readonly]="isLocked()" [class.disabled-input]="isLocked()" />
          </div>
        </div>

        <!-- Контент страницы (MongoDB) -->
        <div class="form-card">
          <h2>🎨 Контент страницы (MongoDB)</h2>
          <div class="form-row">
            <div class="field">
              <span>Жанр</span>
              <input formControlName="genre" placeholder="Например: jazz, rock" />
            </div>
            <div class="field">
              <span>Возрастное ограничение</span>
              <input formControlName="ageLimit" type="number" placeholder="0" />
            </div>
          </div>
        </div>

        <div class="form-actions">
          <a routerLink="/organizer/dashboard" tuiButton appearance="flat" size="m">Отмена</a>
          <button tuiButton type="submit" appearance="primary" size="m" [disabled]="form.invalid || isSubmitting()">
            {{ isSubmitting() ? 'Сохранение...' : '💾 Сохранить мероприятие' }}
          </button>
        </div>
      </form>
    </div>
  `,
  styles: [`
    .form-container { max-width: 900px; margin: 0 auto; padding: 32px 16px; }
    .form-header { margin-bottom: 24px; }
    .back-link { color: var(--text-secondary); text-decoration: none; font-size: 14px; display: block; margin-bottom: 8px; }
    
    /* 🔥 ДОБАВЛЕНО: Стили для предупреждения и заблокированных полей */
    .alert-warning {
      background: #fff3cd;
      color: #856404;
      border: 1px solid #ffeeba;
      padding: 12px 16px;
      border-radius: 8px;
      margin-bottom: 24px;
      font-weight: 500;
    }
    .disabled-input {
      background-color: #f5f5f5;
      color: #999;
      cursor: not-allowed;
      border-color: #e0e0e0;
    }

    .event-form { display: flex; flex-direction: column; gap: 24px; }
    .form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 32px; }
    @media (max-width: 768px) { .form-grid { grid-template-columns: 1fr; } }
    .form-column { display: flex; flex-direction: column; gap: 16px; }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    .section { background: var(--bg-surface); padding: 24px; border-radius: 12px; display: flex; flex-direction: column; gap: 16px; }
    .form-actions { display: flex; justify-content: flex-end; gap: 12px; padding-top: 16px; border-top: 1px solid var(--bg-elevated); }
    h2 { margin: 0 0 8px 0; font-size: 1.125rem; }
    .field { display: flex; flex-direction: column; gap: 4px; font-size: 14px; }
    .field input, .field textarea { padding: 10px 12px; border: 1px solid #d0d0d0; border-radius: 8px; font: inherit; }
    .field textarea { min-height: 100px; resize: vertical; }
  `]
})
export class EventFormPage implements OnInit {
  private fb = inject(FormBuilder);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private eventService = inject(EventService);
  private alerts = inject(TuiNotificationService);

  protected readonly isEditMode = signal(false);
  protected readonly isSubmitting = signal(false);
  protected readonly isLocked = signal(false); // 🔥 ДОБАВЛЕНО: флаг блокировки полей
  private eventId: string | null = null;

  protected form = this.fb.group({
    title: ['', Validators.required], 
    description: ['', Validators.required], 
    cover: [''],
    ticketPrice: ['0', [Validators.required, Validators.min(0)]],
    durationMinutes: [90, [Validators.required, Validators.min(1)]],
    startsAt: ['', Validators.required], 
    locationId: ['', Validators.required], 
    type: ['concert', Validators.required],
    genre: [''], 
    ageLimit: [0]
  });

  ngOnInit() {
    this.eventId = this.route.snapshot.paramMap.get('id');
    if (this.eventId) {
      this.isEditMode.set(true);
      this.loadEventData();
    }
  }

  private loadEventData() {
    if (!this.eventId) return;

    this.eventService.getEvent(Number(this.eventId)).subscribe({
      next: (event) => {
        const startDate = new Date(event.starts_at);
        const formattedDate = this.formatDateForInput(startDate);

        this.form.patchValue({
          title: event.title,
          description: event.description,
          cover: event.cover || '',
          ticketPrice: event.ticket_price,
          durationMinutes: event.duration_minutes,
          startsAt: formattedDate,
          locationId: event.location.id.toString(),
          type: event.type
        });

        // 🔥 ДОБАВЛЕНО: Проверяем, проданы ли уже билеты
        // Если доступных мест меньше, чем вместимость площадки, значит продажи идут
        const isSold = (event.location.capacity ?? 0) > event.available;
        this.isLocked.set(isSold);

        this.eventService.getEventPage(Number(this.eventId)).subscribe({
          next: (page) => {
            this.form.patchValue({
              genre: page.details?.genre || '',
              ageLimit: page.details?.age_limit || 0
            });
          },
          error: () => {
            console.log('Страница мероприятия в MongoDB не найдена');
          }
        });
      },
      error: (err) => {
        console.error('Ошибка загрузки данных мероприятия:', err);
        this.alerts.open('Не удалось загрузить данные мероприятия', { appearance: 'error' }).subscribe();
      }
    });
  }

  private formatDateForInput(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day}T${hours}:${minutes}`;
  }

  async onSubmit() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    
    this.isSubmitting.set(true);
    
    try {
      // getRawValue() включает в себя даже заблокированные (readonly/disabled) поля, 
      // что позволяет отправить полный объект на бэкенд
      const rawValue = this.form.getRawValue();
      const { genre, ageLimit, ...rawEventData } = rawValue;

      const pgPayload = {
        title: String(rawValue.title),
        description: String(rawValue.description),
        cover: String(rawValue.cover),
        starts_at: rawValue.startsAt ? new Date(rawValue.startsAt).toISOString() : undefined,
        duration_minutes: Number(rawValue.durationMinutes),
        type: String(rawValue.type),
        ticket_price: String(rawValue.ticketPrice),
        location_id: Number(rawValue.locationId),
      };

      const event = this.isEditMode()
        ? await this.eventService.updateEvent(this.eventId!, pgPayload).toPromise()
        : await this.eventService.createEvent(pgPayload).toPromise();

      if (event) {
        const eventId = event.id; 
        
        const mongoPayload = {
          summary: pgPayload.description || '',
          details: { 
            genre: String(genre || ''), 
            age_limit: Number(ageLimit) || 0
          },
          program: [], 
          performer_ids: [],
          gallery: []
        };

        try {
          await this.eventService.putEventPage(eventId, mongoPayload).toPromise();
        } catch (mongoError: any) {
          console.warn('Мероприятие создано, но не удалось сохранить страницу в MongoDB:', mongoError);
        }
      }

      await this.alerts.open('Мероприятие успешно сохранено!', { appearance: 'success' }).subscribe();
      this.router.navigate(['/organizer/dashboard']);
      
    } catch (error: any) {
      console.error('Ошибка сохранения:', error);
      const errorMsg = error.error?.message || 'Ошибка сохранения мероприятия';
      await this.alerts.open(errorMsg, { appearance: 'error' }).subscribe();
    } finally {
      this.isSubmitting.set(false);
    }
  }
}