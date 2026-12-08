import { TuiRoot } from '@taiga-ui/core';
import { Component, inject, signal } from '@angular/core';
import { RouterOutlet, RouterLink } from '@angular/router';
import { AuthService } from './core/services/auth.service';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, TuiRoot, CommonModule],
  template: `
    <tui-root>
      <nav style="background: #1976d2; color: white; padding: 16px; display: flex; justify-content: space-between; align-items: center; font-family: sans-serif;">
        <a routerLink="/" style="color: white; text-decoration: none; font-weight: bold; font-size: 1.2em;">Poster Афиша</a>
        <div style="display: flex; gap: 16px; align-items: center;">
          @if (currentUser$ | async; as user) {
            @if (user.role === 'organizer') {
              <a routerLink="/organizer/dashboard" style="color: #fff; text-decoration: none; font-weight: 500; background: rgba(255,255,255,0.2); padding: 6px 12px; border-radius: 6px;">Кабинет организатора</a>
            }
            <a routerLink="/profile" style="color: white; text-decoration: none;">Профиль</a>
            <span style="color: #e3f2fd;">{{ user.name }}</span>
          } @else {
            <a routerLink="/login" style="color: white; text-decoration: none;">Вход</a>
            <a routerLink="/register" style="color: white; text-decoration: none; font-weight: bold;">Регистрация</a>
          }
        </div>
      </nav>
      <router-outlet></router-outlet>
      <router-outlet></router-outlet>
    </tui-root>
  `,
  styles: []
})
export class App {
  protected readonly title = signal('frontend');
  private readonly authService = inject(AuthService);
  protected readonly currentUser$ = this.authService.currentUser$;
}