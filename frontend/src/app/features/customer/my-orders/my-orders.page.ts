import { Component, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TuiButton, TuiNotificationService } from '@taiga-ui/core';
import { TuiBadge } from '@taiga-ui/kit';
import { OrderService, Order } from '../../../core/services/order.service';
import { EventService } from '../../../core/services/event.service';

@Component({
  selector: 'app-my-orders',
  standalone: true,
  imports: [CommonModule, RouterLink, TuiButton],
  template: `
    <div class="container">
      <div class="page-header">
        <h1>Мои заказы и билеты</h1>
        <p class="subtitle">Управляйте своими покупками и возвращайте билеты при необходимости</p>
      </div>

      @if (isLoading()) {
        <div class="loading-state">Загрузка заказов...</div>
      } @else if (orders().length === 0) {
        <div class="empty-state">
          <div class="empty-icon">🎟️</div>
          <h3>У вас пока нет заказов</h3>
          <p>Самое время найти интересное мероприятие!</p>
          <a routerLink="/" class="btn">Перейти к афише</a>
        </div>
      } @else {
        <div class="orders-list">
          @for (order of orders(); track order.id) {
            <div class="order-card" [class.is-refunded]="order.status === 'refunded'">
              <div class="order-header" (click)="toggleOrder(order.id)">
                <div class="order-summary">
                  <span class="order-id">Заказ #{{ order.id }}</span>
                  <h3 class="event-title">{{ order.event_title }}</h3>
                  <span class="order-total">{{ order.total_price }} ₽</span>
                </div>
                <div class="order-meta">
                  <span class="status-badge" [class]="getStatusClass(order.status)">
                    {{ getStatusLabel(order.status) }}
                  </span>
                  <span class="toggle-icon">{{ expandedOrderId() === order.id ? '▲' : '▼' }}</span>
                </div>
              </div>

              @if (expandedOrderId() === order.id) {
                <div class="order-details">
                  <div class="tickets-list">
                    @for (ticket of order.tickets; track ticket.id) {
                      <label class="ticket-item" [class.is-returned]="ticket.status === 'returned'">
                        <input 
                          type="checkbox" 
                          [checked]="selectedTickets().has(ticket.id)"
                          (change)="toggleTicketSelection(ticket.id, order.id)"
                          [disabled]="ticket.status !== 'valid' || isProcessingRefund()"
                        />
                        <div class="ticket-info">
                          <span class="ticket-id">Билет #{{ ticket.id }}</span>
                          <span class="ticket-price">{{ ticket.price }} ₽</span>
                          <span class="ticket-status">{{ getTicketStatusLabel(ticket.status) }}</span>
                        </div>
                      </label>
                    }
                  </div>

                  @if (canRefund(order)) {
                    <div class="refund-actions">
                      <p class="refund-hint">
                        Выбрано билетов: <strong>{{ getSelectedCountForOrder(order.id) }}</strong> 
                        на сумму <strong>{{ getSelectedSumForOrder(order) }} ₽</strong>
                      </p>
                      <button 
                        tuiButton 
                        appearance="destructive" 
                        size="m"
                        [disabled]="getSelectedCountForOrder(order.id) === 0 || isProcessingRefund()"
                        (click)="processRefund(order)"
                      >
                        {{ isProcessingRefund() ? 'Обработка...' : 'Вернуть выбранные билеты' }}
                      </button>
                    </div>
                  } @else if (order.status === 'refunded') {
                    <p class="refund-hint refunded-msg">Все билеты по этому заказу уже возвращены.</p>
                  }
                </div>
              }
            </div>
          }
        </div>
      }
    </div>
  `,
  styleUrls: ['./my-orders.page.scss']
})
export class MyOrdersPage implements OnInit {
  private orderService = inject(OrderService);
  private eventService = inject(EventService); // Для проверки, не началось ли мероприятие
  private alerts = inject(TuiNotificationService);

  protected readonly orders = signal<Order[]>([]);
  protected readonly isLoading = signal(true);
  protected readonly expandedOrderId = signal<number | null>(null);
  protected readonly selectedTickets = signal<Set<number>>(new Set());
  protected readonly isProcessingRefund = signal(false);

  ngOnInit() {
    this.loadOrders();
  }

  private loadOrders() {
    this.isLoading.set(true);
    this.orderService.getMyOrders().subscribe({
      next: (data) => {
        this.orders.set(data);
        this.isLoading.set(false);
      },
      error: () => {
        this.isLoading.set(false);
        this.alerts.open('Ошибка загрузки заказов', { appearance: 'error' }).subscribe();
      }
    });
  }

  toggleOrder(orderId: number) {
    if (this.expandedOrderId() === orderId) {
      this.expandedOrderId.set(null);
      this.selectedTickets.set(new Set());
    } else {
      this.expandedOrderId.set(orderId);
      this.selectedTickets.set(new Set());
    }
  }

  toggleTicketSelection(ticketId: number, orderId: number) {
    const current = this.expandedOrderId();
    if (current !== orderId) return;

    const selected = this.selectedTickets();
    if (selected.has(ticketId)) {
      selected.delete(ticketId);
    } else {
      selected.add(ticketId);
    }
    this.selectedTickets.set(new Set(selected));
  }

  canRefund(order: Order): boolean {
    // Возврат возможен только для оплаченных заказов с активными билетами
    return order.status === 'paid' && order.tickets.some(t => t.status === 'valid');
  }

  getSelectedCountForOrder(orderId: number): number {
    let count = 0;
    this.selectedTickets().forEach(id => {
      const order = this.orders().find(o => o.id === orderId);
      if (order?.tickets.some(t => t.id === id)) {
        count++;
      }
    });
    return count;
  }

  getSelectedSumForOrder(order: Order): string {
    let sum = 0;
    this.selectedTickets().forEach(id => {
      const ticket = order.tickets.find(t => t.id === id);
      if (ticket) {
        sum += parseFloat(ticket.price);
      }
    });
    return sum.toFixed(2);
  }

  processRefund(order: Order) {
    const ticketIds = Array.from(this.selectedTickets()).filter(id => 
      order.tickets.some(t => t.id === id && t.status === 'valid')
    );

    if (ticketIds.length === 0) return;

    if (!confirm(`Вы уверены, что хотите вернуть ${ticketIds.length} билет(ов)? Средства будут возвращены на исходный способ оплаты.`)) {
      return;
    }

    this.isProcessingRefund.set(true);
    this.orderService.refundOrder(order.id, ticketIds).subscribe({
      next: (updatedOrder) => {
        this.isProcessingRefund.set(false);
        this.selectedTickets.set(new Set());
        this.expandedOrderId.set(null);
        
        // Обновляем список заказов
        this.orders.set(this.orders().map(o => o.id === updatedOrder.id ? updatedOrder : o));
        
        this.alerts.open('Билеты успешно возвращены!', { appearance: 'success' }).subscribe();
      },
      error: (err) => {
        this.isProcessingRefund.set(false);
        const msg = err.error?.message || 'Не удалось оформить возврат';
        this.alerts.open(msg, { appearance: 'error' }).subscribe();
      }
    });
  }

  getStatusLabel(status: string): string {
    const map: Record<string, string> = {
      'paid': 'Оплачен',
      'refunded': 'Возвращен',
      'cancelled': 'Отменен',
      'pending': 'Ожидает оплаты'
    };
    return map[status] || status;
  }

  getStatusClass(status: string): string {
    const map: Record<string, string> = {
      'paid': 'badge-success',
      'refunded': 'badge-muted',
      'cancelled': 'badge-error',
      'pending': 'badge-warning'
    };
    return map[status] || 'badge-primary';
  }

  getTicketStatusLabel(status: string): string {
    const map: Record<string, string> = {
      'valid': 'Действителен',
      'returned': 'Возвращен',
      'used': 'Использован',
      'cancelled': 'Отменен'
    };
    return map[status] || status;
  }
}