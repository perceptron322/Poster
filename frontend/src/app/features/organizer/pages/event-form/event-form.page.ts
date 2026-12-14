// src/app/features/organizer/pages/event-form/event-form.page.ts

import { Component, inject, OnInit, ChangeDetectionStrategy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TuiButton, TuiNotificationService } from '@taiga-ui/core';
import { EventService, EventModel, Location } from '../../../../core/services/event.service';
import { EVENT_TYPES } from '../../../../core/utils/event-types';
import { titleUniqueValidator } from '../../../../core/validators/title-unique.validator';
import { TitleAvailabilityService } from '../../../../core/services/title-availability.service';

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

          <!-- 🔥 Название с индикаторами -->
          <div class="field">
            <span>Название мероприятия</span>
            <div class="input-with-status">
              <input
                formControlName="title"
                type="text"
                placeholder="Например: Вечер джаза"
                [readonly]="isLocked()"
                [class.disabled-input]="isLocked()"
                [class.input-valid]="titleControl.valid && titleControl.touched && !titleControl.pending && !titleControl.errors?.['titleTaken']"
                [class.input-invalid]="titleControl.errors?.['titleTaken']"
                [class.input-loading]="titleControl.pending"
              />
              @if (!isLocked()) {
                <div class="status-icon">
                  @if (titleControl.pending) {
                    <span class="spinner-small" title="Проверяем..."></span>
                  } @else if (titleControl.errors?.['titleTaken']) {
                    <span class="icon-error" title="Такое название уже используется">✗</span>
                  } @else if (titleControl.valid && titleControl.touched && titleControl.value) {
                    <span class="icon-success" title="Название свободно">✓</span>
                  }
                </div>
              }
            </div>

            @if (titleControl.touched && !isLocked()) {
              @if (titleControl.errors?.['required']) {
                <small class="error-msg">Введите название</small>
              } @else if (titleControl.errors?.['minlength']) {
                <small class="error-msg">Минимум 3 символа</small>
              } @else if (titleControl.errors?.['maxlength']) {
                <small class="error-msg">Максимум 200 символов</small>
              } @else if (titleControl.errors?.['titleTaken']) {
                <small class="error-msg warning">
                  ⚠️ Мероприятие с таким названием уже существует. Пожалуйста, выберите другое.
                </small>
              } @else if (titleControl.valid && titleControl.value) {
                <small class="success-msg">✓ Название свободно</small>
              }
            }
          </div>

          <div class="field">
            <span>Описание</span>
            <textarea formControlName="description" placeholder="Расскажите о том, что ждет гостей..." [readonly]="isLocked()" [class.disabled-input]="isLocked()"></textarea>
          </div>
          <div class="field">
            <span>URL обложки</span>
            <input formControlName="cover" type="url" placeholder="https://example.com/image.jpg" [readonly]="isLocked()" [class.disabled-input]="isLocked()" />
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
              <span>Площадка проведения</span>
              <select formControlName="locationId" [class.disabled-input]="isLocked()">
                <option [ngValue]="null" disabled>Выберите площадку из списка</option>
                @for (loc of locations(); track loc.id) {
                  <option [ngValue]="loc.id">{{ loc.name }} — {{ loc.address }} (вместимость: {{ loc.capacity }} чел.)</option>
                }
              </select>
              @if (locations().length === 0 && !isLocked()) {
                <small class="field-hint">⚠️ Загрузка списка площадок...</small>
              }
            </div>
          </div>
          <div class="field">
            <span>Тип мероприятия</span>
            <select formControlName="type" [class.disabled-input]="isLocked()">
              @for (type of eventTypes; track type.value) {
                <option [value]="type.value">{{ type.label }}</option>
              }
            </select>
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
    .form-container { max-width: 900px; margin: 0 auto; padding: 40px 24px; }

    .form-header { text-align: center; margin-bottom: 40px; }
    .form-header .back-link { display: inline-flex; align-items: center; gap: 6px; color: #64748b; text-decoration: none; font-size: 0.9rem; font-weight: 600; margin-bottom: 16px; padding: 6px 12px; border-radius: 8px; transition: all 0.2s; }
    .form-header .back-link:hover { color: #4f46e5; background: #eff6ff; }
    .form-header h1 { font-size: 2.25rem; font-weight: 800; background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; margin: 0; letter-spacing: -0.02em; }

    .alert-warning { background: linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%); border: 1px solid #fcd34d; color: #92400e; padding: 16px 20px; border-radius: 12px; margin-bottom: 32px; display: flex; align-items: flex-start; gap: 12px; font-weight: 500; box-shadow: 0 4px 6px -1px rgba(245, 158, 11, 0.1); }
    .alert-warning span:first-child { font-size: 1.25rem; }

    .form-card { background: #ffffff; padding: 32px; border-radius: 16px; border: 1px solid #e2e8f0; display: flex; flex-direction: column; gap: 24px; margin-bottom: 24px; position: relative; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.02); transition: transform 0.2s ease, box-shadow 0.2s ease; }
    .form-card::before { content: ''; position: absolute; top: 0; left: 0; right: 0; height: 4px; background: linear-gradient(90deg, #4f46e5, #8b5cf6); opacity: 0.8; }
    .form-card:hover { box-shadow: 0 12px 24px -8px rgba(79, 70, 229, 0.08); transform: translateY(-2px); }

    h2 { display: flex; align-items: center; gap: 10px; font-size: 1.25rem; font-weight: 700; color: #0f172a; margin: 0 0 8px 0; padding-bottom: 12px; border-bottom: 2px solid #f1f5f9; }

    .form-row { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
    @media (max-width: 768px) { .form-row { grid-template-columns: 1fr; } }

    .field { display: flex; flex-direction: column; gap: 8px; }
    .field span { font-size: 0.875rem; font-weight: 600; color: #334155; }

    .field input, .field textarea, .field select { width: 100%; padding: 12px 16px; border: 1px solid #cbd5e1; border-radius: 10px; font: inherit; font-size: 0.95rem; background: #ffffff; color: #0f172a; transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1); }
    .field input:hover, .field textarea:hover, .field select:hover { border-color: #94a3b8; }
    .field input:focus, .field textarea:focus, .field select:focus { outline: none; border-color: #4f46e5; box-shadow: 0 0 0 4px rgba(79, 70, 229, 0.1); }
    .field input.disabled-input, .field input[readonly], .field input[disabled],
    .field textarea.disabled-input, .field textarea[readonly], .field textarea[disabled],
    .field select.disabled-input, .field select[disabled] { background-color: #f8fafc; color: #94a3b8; border-color: #e2e8f0; cursor: not-allowed; }
    .field input.disabled-input:focus, .field input[readonly]:focus, .field input[disabled]:focus,
    .field textarea.disabled-input:focus, .field textarea[readonly]:focus, .field textarea[disabled]:focus,
    .field select.disabled-input:focus, .field select[disabled]:focus { box-shadow: none; border-color: #e2e8f0; }

    .field textarea { min-height: 120px; resize: vertical; line-height: 1.5; }

    .field select { cursor: pointer; appearance: none; background-image: url("data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3e%3cpath stroke='%236b7280' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='M6 8l4 4 4-4'/%3e%3c/svg%3e"); background-position: right 12px center; background-repeat: no-repeat; background-size: 20px; padding-right: 40px; }

    .field-hint { display: block; margin-top: 4px; font-size: 0.8rem; color: #f59e0b; font-weight: 500; }

    /* 🔥 Индикаторы названия */
    .input-with-status { position: relative; display: flex; align-items: center; }
    .input-with-status input { width: 100%; padding-right: 44px; }
    .status-icon { position: absolute; right: 14px; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; }
    .icon-success { color: #10b981; font-weight: 700; font-size: 1.25rem; animation: popIn 0.3s ease-out; }
    .icon-error { color: #ef4444; font-weight: 700; font-size: 1.25rem; animation: shake 0.4s ease-in-out; }
    .spinner-small { width: 18px; height: 18px; border: 2px solid #e2e8f0; border-top-color: #4f46e5; border-radius: 50%; animation: spin 0.8s linear infinite; }
    .input-valid { border-color: #10b981 !important; }
    .input-invalid { border-color: #ef4444 !important; background: #fef2f2 !important; }
    .input-loading { border-color: #4f46e5 !important; }
    .error-msg { color: #ef4444; font-size: 0.8rem; font-weight: 500; margin-top: 4px; display: block; }
    .error-msg.warning { color: #d97706; background: #fffbeb; padding: 6px 10px; border-radius: 6px; border: 1px solid #fcd34d; }
    .success-msg { color: #10b981; font-size: 0.8rem; font-weight: 600; margin-top: 4px; display: block; animation: popIn 0.3s ease-out; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes popIn { 0% { transform: scale(0); opacity: 0; } 50% { transform: scale(1.2); } 100% { transform: scale(1); opacity: 1; } }
    @keyframes shake { 0%, 100% { transform: translateX(0); } 25% { transform: translateX(-4px); } 75% { transform: translateX(4px); } }

    .form-actions { position: sticky; bottom: 0; background: rgba(255, 255, 255, 0.9); backdrop-filter: blur(8px); padding: 20px 0; margin-top: 16px; border-top: 1px solid #e2e8f0; display: flex; justify-content: flex-end; gap: 16px; z-index: 20; }
    .form-actions button[tuiButton][appearance="primary"] { background: linear-gradient(135deg, #4f46e5 0%, #4338ca 100%); border: none; box-shadow: 0 4px 6px -1px rgba(79, 70, 229, 0.3); }
    .form-actions button[tuiButton][appearance="primary"]:hover:not([disabled]) { background: linear-gradient(135deg, #4338ca 0%, #3730a3 100%); box-shadow: 0 6px 8px -1px rgba(79, 70, 229, 0.4); transform: translateY(-1px); }
  `]
})
export class EventFormPage implements OnInit {
  private fb = inject(FormBuilder);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private eventService = inject(EventService);
  private alerts = inject(TuiNotificationService);
  private titleService = inject(TitleAvailabilityService);

  protected readonly eventTypes = EVENT_TYPES;
  protected readonly locations = signal<Location[]>([]);

  protected readonly isEditMode = signal(false);
  protected readonly isSubmitting = signal(false);
  protected readonly isLocked = signal(false);

  private eventId: string | null = null;

  protected form = this.fb.group({
    title: ['',
      [Validators.required, Validators.minLength(3), Validators.maxLength(200)],
      [titleUniqueValidator()]
    ],
    description: ['', Validators.required],
    cover: [''],
    ticketPrice: ['0', [Validators.required, Validators.min(0)]],
    durationMinutes: [90, [Validators.required, Validators.min(1)]],
    startsAt: ['', Validators.required],
    locationId: [null as number | null, Validators.required],
    type: ['concert', Validators.required],
    genre: [''],
    ageLimit: [0]
  });

  get titleControl() { return this.form.get('title')!; }

  ngOnInit() {
    this.eventId = this.route.snapshot.paramMap.get('id');
    this.loadLocations();
    this.titleService.loadFilter().subscribe();

    if (this.eventId) {
      this.isEditMode.set(true);
      this.loadEventData();
    }
  }

  private loadLocations() {
    this.eventService.getLocations().subscribe({
      next: (locs) => this.locations.set(locs),
      error: () => {
        this.alerts.open('Не удалось загрузить список площадок', { appearance: 'error' }).subscribe();
      }
    });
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
          locationId: event.location.id,
          type: event.type
        });

        const isSold = (event.location.capacity ?? 0) > event.available;
        this.isLocked.set(isSold);

        const lockable = ['title', 'ticketPrice', 'durationMinutes', 'startsAt', 'locationId', 'type'];
        if (isSold) {
          lockable.forEach(name => this.form.get(name)?.disable({ emitEvent: false }));
        } else {
          lockable.forEach(name => this.form.get(name)?.enable({ emitEvent: false }));
        }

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

      this.alerts.open('Мероприятие успешно сохранено!', { appearance: 'success' }).subscribe();
      this.router.navigate(['/organizer/dashboard']);

    } catch (error: any) {
      console.error('Ошибка сохранения:', error);
      const errorMsg = error.error?.message || 'Ошибка сохранения мероприятия';
      this.alerts.open(errorMsg, { appearance: 'error' }).subscribe();
    } finally {
      this.isSubmitting.set(false);
    }
  }
}