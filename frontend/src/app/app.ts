import { Component, inject } from '@angular/core';
import { RouterOutlet, RouterLink } from '@angular/router';
import { TuiRoot } from '@taiga-ui/core';
import { CommonModule } from '@angular/common';
import { AuthService } from './core/services/auth.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, TuiRoot, CommonModule],
  template: `
    <tui-root>
      <div class="app-layout">
        <header class="header">
          <div class="container header-inner">
            <a routerLink="/" class="logo">
              <span class="logo-icon">🎭</span>
              <span class="logo-text">Poster</span>
            </a>
            
            <nav class="nav">
              @if (currentUser$ | async; as user) {
                
                <!-- Кнопка только для организаторов -->
                @if (user.role === 'organizer') {
                  <a routerLink="/organizer/dashboard" class="nav-link organizer-link">
                    <span>🛠️ Кабинет организатора</span>
                  </a>
                }

                <!-- Профиль пользователя -->
                <a routerLink="/profile/orders" class="nav-link">
                  <span>🎟️</span>
                  <span>Мои заказы</span>
                </a>
                <a routerLink="/profile" class="nav-link">
                  <span class="user-avatar">{{ user.name | slice:0:1 | uppercase }}</span>
                  <span>{{ user.name }}</span>
                </a>
              } @else {
                <a routerLink="/login" class="nav-link">Вход</a>
                <a routerLink="/register" class="btn">Регистрация</a>
              }
            </nav>
          </div>
        </header>

        <main class="main">
          <router-outlet></router-outlet>
        </main>

        <footer class="footer">
          <div class="container footer-inner">
            <p>&copy; {{ currentYear }} Poster. Все права защищены.</p>
            <div class="footer-links">
              <a routerLink="/">О нас</a>
              <a routerLink="/">Поддержка</a>
              <a routerLink="/">Правила</a>
            </div>
          </div>
        </footer>
      </div>
    </tui-root>
  `,
  styleUrls: ['./app.scss']
})
export class App {
  protected readonly authService = inject(AuthService);
  protected readonly currentUser$ = this.authService.currentUser$;
  protected readonly currentYear = new Date().getFullYear();
}