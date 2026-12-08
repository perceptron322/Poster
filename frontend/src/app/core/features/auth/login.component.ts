import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators, FormGroup } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink],
  template: `
    <div class="container">
      <h2>Вход в аккаунт</h2>
      <form [formGroup]="form" (ngSubmit)="onSubmit()">
        <div class="form-group">
          <label>Email</label>
          <input type="email" formControlName="email" class="form-control" />
        </div>
        <div class="form-group">
          <label>Пароль</label>
          <input type="password" formControlName="password" class="form-control" />
        </div>
        <button type="submit" [disabled]="form.invalid || isLoading" class="btn-submit">
          {{ isLoading ? 'Загрузка...' : 'Войти' }}
        </button>
        <p class="link-text">Нет аккаунта? <a routerLink="/register">Зарегистрироваться</a></p>
      </form>
    </div>
  `,
  styles: [`
    .container { max-width: 400px; margin: 40px auto; padding: 24px; border: 1px solid #e0e0e0; border-radius: 8px; background: #fff; }
    .form-group { margin-bottom: 16px; }
    .form-control { width: 100%; padding: 10px; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box; }
    .btn-submit { width: 100%; padding: 12px; background: #1976d2; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 16px; }
    .btn-submit:disabled { background: #ccc; cursor: not-allowed; }
    .link-text { text-align: center; margin-top: 16px; }
  `]
})
export class LoginComponent {
  isLoading = false;
  form: FormGroup; // Объявляем тип, но инициализируем в конструкторе

  constructor(
    private fb: FormBuilder, 
    private authService: AuthService, 
    private router: Router
  ) {
    // Инициализируем форму после того, как fb гарантированно доступен
    this.form = this.fb.group({
      email: ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required]]
    });
  }

  onSubmit() {
    if (this.form.invalid) return;
    this.isLoading = true;
    const { email, password } = this.form.value;
    this.authService.login(email!, password!).subscribe({
      next: () => this.router.navigate(['/']),
      error: (err) => {
        this.isLoading = false;
        alert('Ошибка входа: ' + (err.error?.message || 'Неизвестная ошибка'));
      }
    });
  }
}