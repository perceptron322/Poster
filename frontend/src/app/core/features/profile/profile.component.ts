import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { AuthService, User } from '../../services/auth.service';
import { OrderService, Order } from '../../services/order.service';

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="container">
      @if (user) {
        <div class="header">
          <h2>Привет, {{ user.name }}!</h2>
          <p><strong>Email:</strong> {{ user.email }}</p>
          <p><strong>Роль:</strong> {{ user.role === 'organizer' ? 'Организатор' : 'Покупатель' }}</p>
          <button (click)="logout()" class="btn-logout">Выйти из аккаунта</button>
        </div>

        <h3>Мои заказы</h3>
        @if (loading) { <p>Загрузка заказов...</p> }
        @if (!loading && orders.length === 0) { <p class="empty">У вас пока нет заказов.</p> }
        
        <div class="orders-list">
          @for (order of orders; track order.id) {
            <div class="order-card">
              <h4>Заказ #{{ order.id }} — {{ order.event_title }}</h4>
              <p><strong>Статус:</strong> <span [class]="getStatusClass(order.status)">{{ order.status }}</span></p>
              <p><strong>Сумма:</strong> {{ order.total_price }} ₽</p>
              <p><strong>Билетов:</strong> {{ order.tickets.length }}</p>
            </div>
          }
        </div>
      } @else {
        <p>Загрузка профиля...</p>
      }
    </div>
  `,
  styles: [`
    .container { max-width: 800px; margin: 0 auto; padding: 24px; font-family: sans-serif; }
    .header { background: #f5f5f5; padding: 20px; border-radius: 8px; margin-bottom: 24px; }
    .btn-logout { padding: 8px 16px; background: #d32f2f; color: white; border: none; border-radius: 4px; cursor: pointer; margin-top: 10px; }
    .order-card { border: 1px solid #e0e0e0; padding: 16px; border-radius: 8px; margin-bottom: 12px; background: #fff; }
    .empty { color: #666; font-style: italic; }
    .status-paid { color: #2e7d32; font-weight: bold; }
    .status-pending { color: #f57c00; font-weight: bold; }
    .status-refunded, .status-cancelled { color: #d32f2f; font-weight: bold; }
  `]
})
export class ProfileComponent implements OnInit {
  user: User | null = null;
  orders: Order[] = [];
  loading = true;

  constructor(private authService: AuthService, private orderService: OrderService, private router: Router) {}

  ngOnInit() {
    this.authService.fetchCurrentUser().subscribe({
      next: (user) => {
        this.user = user;
        this.orderService.getMyOrders().subscribe({
          next: (orders) => {
            this.orders = orders;
            this.loading = false;
          },
          error: () => { this.loading = false; }
        });
      },
      error: () => this.router.navigate(['/login'])
    });
  }

  getStatusClass(status: string): string {
    return `status-${status}`;
  }

  logout() {
    this.authService.logout().subscribe(() => {
      this.router.navigate(['/']);
    });
  }
}