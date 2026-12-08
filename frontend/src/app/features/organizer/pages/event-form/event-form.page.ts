import { Component, inject, OnInit, ChangeDetectionStrategy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TuiButton, TuiAlertService } from '@taiga-ui/core';
import { EventService, EventDto } from '../../../../core/services/event.service';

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

      <form [formGroup]="form" (ngSubmit)="onSubmit()" class="event-form">
        <div class="form-grid">
          <div class="form-column">
            <h2>Основная информация</h2>
            <label class="field">
              <span>Название</span>
              <input formControlName="title" type="text" />
            </label>
            <label class="field">
              <span>Описание</span>
              <textarea formControlName="description"></textarea>
            </label>
            <label class="field">
              <span>URL обложки</span>
              <input formControlName="cover" type="url" />
            </label>
          </div>

          <div class="form-column">
            <h2>Детали</h2>
            <div class="row">
              <label class="field">
                <span>Цена (₽)</span>
                <input formControlName="ticketPrice" type="number" />
              </label>
              <label class="field">
                <span>Длительность (мин)</span>
                <input formControlName="durationMinutes" type="number" />
              </label>
            </div>
            <label class="field">
              <span>Дата и время</span>
              <input formControlName="startsAt" type="datetime-local" />
            </label>
            <label class="field">
              <span>ID площадки</span>
              <input formControlName="locationId" />
            </label>
            <label class="field">
              <span>Тип</span>
              <input formControlName="type" />
            </label>
          </div>
        </div>

        <section class="section">
          <h2>Контент страницы (MongoDB)</h2>
          <div class="row">
            <label class="field">
              <span>Жанр</span>
              <input formControlName="genre" />
            </label>
            <label class="field">
              <span>Возраст</span>
              <input formControlName="ageLimit" type="number" />
            </label>
          </div>
        </section>

        <div class="form-actions">
          <a routerLink="/organizer/dashboard" tuiButton appearance="secondary" size="m">Отмена</a>
          <button tuiButton type="submit" appearance="primary" size="m" [disabled]="form.invalid || isSubmitting()">
            {{ isSubmitting() ? 'Сохранение...' : 'Сохранить' }}
          </button>
        </div>
      </form>
    </div>
  `,
  styles: [`
    .form-container { max-width: 900px; margin: 0 auto; padding: 32px 16px; }
    .form-header { margin-bottom: 24px; }
    .back-link { color: var(--text-secondary); text-decoration: none; font-size: 14px; display: block; margin-bottom: 8px; }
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
  private alerts = inject(TuiAlertService);

  protected readonly isEditMode = signal(false);
  protected readonly isSubmitting = signal(false);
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
      // TODO: Здесь можно добавить загрузку данных события для редактирования
      // this.eventService.getEvent(this.eventId).subscribe(data => this.form.patchValue(data));
    }
  }

  async onSubmit() {
    if (this.form.invalid) return;
    this.isSubmitting.set(true);
    
    try {
      const rawValue = this.form.getRawValue();
      const { genre, ageLimit, ...rawEventData } = rawValue;

      // <-- ИСПРАВЛЕНО: Преобразуем null в undefined, чтобы удовлетворить TypeScript
      const eventData: Partial<EventDto> = {
        title: rawEventData.title ?? undefined,
        description: rawEventData.description ?? undefined,
        cover: rawEventData.cover || undefined,
        ticketPrice: rawEventData.ticketPrice?.toString() ?? undefined,
        durationMinutes: rawEventData.durationMinutes ?? undefined,
        startsAt: rawEventData.startsAt ?? undefined,
        locationId: rawEventData.locationId ?? undefined,
        type: rawEventData.type ?? undefined,
      };

      // 1. Сохраняем в PostgreSQL
      const event = this.isEditMode()
        ? await this.eventService.updateEvent(this.eventId!, eventData).toPromise()
        : await this.eventService.createEvent(eventData).toPromise();

      // 2. Публикуем контент в MongoDB
      if (event) {
        await this.eventService.putEventPage(event.id, {
          summary: eventData.description || '',
          details: { 
            genre: (genre as string) || '', 
            ageLimit: Number(ageLimit) || 0 
          },
          program: [], 
          performerIds: [], 
          gallery: []
        }).toPromise();
      }

      await this.alerts.open('Мероприятие успешно сохранено!', { appearance: 'success' });
      this.router.navigate(['/organizer/dashboard']);
      
    } catch (error: any) {
      console.error('Ошибка сохранения:', error);
      await this.alerts.open(error.error?.message || 'Ошибка сохранения', { appearance: 'error' });
    } finally {
      this.isSubmitting.set(false);
    }
  }
}