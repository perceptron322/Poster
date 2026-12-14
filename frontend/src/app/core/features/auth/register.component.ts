import { Component, inject, OnInit , signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TuiButton, TuiNotificationService, TuiError } from '@taiga-ui/core';
import { AuthService } from '../../services/auth.service';
import { EmailAvailabilityService } from '../../services/email-availability.service';
import { emailUniqueValidator } from '../../validators/email-unique.validator';

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, TuiButton, TuiError],
  template: `
    <div class="auth-container">
      <div class="auth-card">
        <h1 class="auth-title">Создание аккаунта</h1>
        <p class="auth-subtitle">Присоединяйтесь к Poster — найдите лучшие мероприятия</p>

        <form [formGroup]="form" (ngSubmit)="onSubmit()" class="auth-form">
          
          <div class="field">
            <label>Имя</label>
            <input formControlName="name" type="text" placeholder="Ваше имя" />
          </div>

          <!-- 🔥 Поле email с async-валидатором -->
          <div class="field email-field">
            <label>Email</label>
            <div class="input-with-status">
              <input 
                formControlName="email" 
                type="email" 
                placeholder="example@mail.com"
                [class.input-valid]="emailControl.valid && emailControl.touched && !emailControl.pending"
                [class.input-invalid]="emailControl.errors?.['emailTaken']"
                [class.input-loading]="emailControl.pending"
              />
              
              <!-- Индикаторы состояния -->
              <div class="status-icon">
                @if (emailControl.pending) {
                  <span class="spinner-small" title="Проверяем..."></span>
                } @else if (emailControl.errors?.['emailTaken']) {
                  <span class="icon-error" title="Email уже занят">✗</span>
                } @else if (emailControl.valid && emailControl.touched && emailControl.value) {
                  <span class="icon-success" title="Email свободен">✓</span>
                }
              </div>
            </div>

            <!-- Сообщения об ошибках -->
            @if (emailControl.touched) {
              @if (emailControl.errors?.['required']) {
                <small class="error-msg">Введите email</small>
              } @else if (emailControl.errors?.['email']) {
                <small class="error-msg">Некорректный формат email</small>
              } @else if (emailControl.errors?.['emailTaken']) {
                <small class="error-msg warning">
                  ⚠️ Этот email уже зарегистрирован. 
                  <a routerLink="/login">Войти в аккаунт?</a>
                </small>
              } @else if (emailControl.valid && emailControl.value) {
                <small class="success-msg">✓ Email свободен</small>
              }
            }
          </div>

          <div class="field">
            <label>Пароль</label>
            <input formControlName="password" type="password" placeholder="Минимум 8 символов" />
            @if (passwordControl.touched && passwordControl.errors?.['minlength']) {
              <small class="error-msg">Пароль должен быть не короче 8 символов</small>
            }
          </div>

          <button 
            tuiButton 
            type="submit" 
            appearance="primary" 
            size="m" 
            [disabled]="form.invalid || isSubmitting()"
            class="submit-btn"
          >
            {{ isSubmitting() ? 'Создание...' : 'Зарегистрироваться' }}
          </button>

          <p class="auth-footer">
            Уже есть аккаунт? <a routerLink="/login">Войти</a>
          </p>
        </form>
      </div>
    </div>
  `,
  styles: [`
    .auth-container {
      min-height: 80vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 32px 16px;
    }
    .auth-card {
      width: 100%;
      max-width: 440px;
      background: white;
      border-radius: 16px;
      padding: 40px 32px;
      box-shadow: 0 12px 32px -8px rgba(0, 0, 0, 0.1);
      border: 1px solid #e2e8f0;
    }
    .auth-title {
      font-size: 1.75rem;
      font-weight: 800;
      margin: 0 0 8px 0;
      background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    .auth-subtitle {
      color: #64748b;
      margin: 0 0 32px 0;
    }
    .auth-form {
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .field label {
      font-size: 0.875rem;
      font-weight: 600;
      color: #334155;
    }
    .field input {
      padding: 12px 16px;
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      font: inherit;
      transition: all 0.2s;
    }
    .field input:focus {
      outline: none;
      border-color: #4f46e5;
      box-shadow: 0 0 0 4px rgba(79, 70, 229, 0.1);
    }
    
    /* 🔥 Стили для поля email с индикатором */
    .input-with-status {
      position: relative;
      display: flex;
      align-items: center;
    }
    .input-with-status input {
      width: 100%;
      padding-right: 44px; /* Место под иконку */
    }
    .status-icon {
      position: absolute;
      right: 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 24px;
    }
    .icon-success {
      color: #10b981;
      font-weight: 700;
      font-size: 1.25rem;
      animation: popIn 0.3s ease-out;
    }
    .icon-error {
      color: #ef4444;
      font-weight: 700;
      font-size: 1.25rem;
      animation: shake 0.4s ease-in-out;
    }
    .spinner-small {
      width: 18px;
      height: 18px;
      border: 2px solid #e2e8f0;
      border-top-color: #4f46e5;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    .input-valid { border-color: #10b981; }
    .input-invalid { border-color: #ef4444; background: #fef2f2; }
    .input-loading { border-color: #4f46e5; }
    
    .error-msg {
      color: #ef4444;
      font-size: 0.8rem;
      font-weight: 500;
      margin: 0;
    }
    .error-msg.warning {
      color: #d97706;
      background: #fffbeb;
      padding: 6px 10px;
      border-radius: 6px;
      border: 1px solid #fcd34d;
    }
    .error-msg a {
      color: #4f46e5;
      font-weight: 600;
      text-decoration: underline;
    }
    .success-msg {
      color: #10b981;
      font-size: 0.8rem;
      font-weight: 600;
      margin: 0;
      animation: popIn 0.3s ease-out;
    }
    
    .submit-btn {
      margin-top: 8px;
      padding: 12px;
      font-size: 1rem;
    }
    .auth-footer {
      text-align: center;
      color: #64748b;
      font-size: 0.9rem;
      margin: 0;
    }
    .auth-footer a {
      color: #4f46e5;
      font-weight: 600;
      text-decoration: none;
    }
    
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes popIn {
      0% { transform: scale(0); opacity: 0; }
      50% { transform: scale(1.2); }
      100% { transform: scale(1); opacity: 1; }
    }
    @keyframes shake {
      0%, 100% { transform: translateX(0); }
      25% { transform: translateX(-4px); }
      75% { transform: translateX(4px); }
    }
  `]
})
export class RegisterComponent implements OnInit {
  private fb = inject(FormBuilder);
  private authService = inject(AuthService);
  private emailService = inject(EmailAvailabilityService);
  private router = inject(Router);
  private alerts = inject(TuiNotificationService);

  protected readonly isSubmitting = signal(false);

  protected form = this.fb.group({
    name: ['', Validators.required],
    email: ['', 
      [Validators.required, Validators.email],
      [emailUniqueValidator()] // 🔥 Async-валидатор через фильтр Блума
    ],
    password: ['', [Validators.required, Validators.minLength(8)]]
  });

  get emailControl() { return this.form.get('email')!; }
  get passwordControl() { return this.form.get('password')!; }

  ngOnInit() {
    // 🔥 Предзагружаем фильтр Блума при открытии страницы
    this.emailService.loadFilter().subscribe();
  }

  async onSubmit() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.isSubmitting.set(true);
    const { name, email, password } = this.form.getRawValue();

    this.authService.register(name!, email!, password!).subscribe({
      next: () => {
        this.alerts.open('Добро пожаловать в Poster! 🎉', { appearance: 'success' }).subscribe();
        this.router.navigate(['/']);
      },
      error: (err) => {
        this.isSubmitting.set(false);
        const msg = err.error?.message || 'Ошибка регистрации';
        this.alerts.open(msg, { appearance: 'error' }).subscribe();
      }
    });
  }
}