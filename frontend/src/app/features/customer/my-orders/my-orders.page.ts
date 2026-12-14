import { Component, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TuiButton, TuiNotificationService } from '@taiga-ui/core';
import { OrderService, Order } from '../../../core/services/order.service';

@Component({
  selector: 'app-my-orders',
  standalone: true,
  imports: [CommonModule, RouterLink, TuiButton],
  template: `
    <div class="container page-wrapper">
      <div class="page-header">
        <h1 class="page-title">🎟️ Мои билеты</h1>
        <p class="page-subtitle">Управляйте покупками, скачивайте пропуска или оформляйте возврат</p>
      </div>

      @if (isLoading()) {
        <div class="loading-state">
          <div class="spinner"></div>
          <span>Синхронизируем ваши заказы...</span>
        </div>
      } @else if (orders().length === 0) {
        <div class="empty-state">
          <div class="empty-icon">🎭</div>
          <h3>Пока пусто</h3>
          <p>Вы еще не приобрели ни одного билета. Самое время найти что-то интересное!</p>
          <a routerLink="/" class="btn btn-primary">Перейти к афише</a>
        </div>
      } @else {
        <div class="orders-list">
          @for (order of orders(); track order.id) {
            <div class="order-card" [class.is-expanded]="expandedOrderId() === order.id" [class.is-refunded]="order.status === 'refunded'">
              
              <!-- Шапка карточки -->
              <div class="order-header" (click)="toggleOrder(order.id)">
                <div class="order-main-info">
                  <div class="order-meta-top">
                    <span class="order-id">Заказ #{{ order.id }}</span>
                    <span class="order-date">📅 {{ order.created_at | date:'dd MMMM yyyy, HH:mm' }}</span>
                  </div>
                  <h3 class="event-title">{{ order.event_title }}</h3>
                </div>
                
                <div class="order-summary-right">
                  <div class="total-price">{{ order.total_price }} ₽</div>
                  <span class="status-badge" [class]="'status-' + order.status">
                    {{ getStatusLabel(order.status) }}
                  </span>
                  <span class="expand-icon">{{ expandedOrderId() === order.id ? '−' : '+' }}</span>
                </div>
              </div>

              <!-- Детали заказа -->
              @if (expandedOrderId() === order.id) {
                <div class="order-details">
                  <div class="tickets-container">
                    <h4 class="section-title">Билеты в заказе ({{ order.tickets.length }} шт.)</h4>
                    
                    @for (ticket of order.tickets; track ticket.id) {
                      <div class="ticket-stub" [class.is-returned]="ticket.status !== 'valid'">
                        
                        <!-- Левая часть билета -->
                        <div class="ticket-main">
                          <div class="ticket-left-accent" [class.accent-valid]="ticket.status === 'valid'" [class.accent-returned]="ticket.status !== 'valid'"></div>
                          <div class="ticket-info">
                            <span class="ticket-label">Пропуск</span>
                            <span class="ticket-number">#{{ ticket.id.toString().padStart(6, '0') }}</span>
                            <span class="ticket-status-text">
                                {{ getTicketStatusLabel(ticket.status, order.event_starts_at) }}
                            </span>
                          </div>
                        </div>

                        <!-- Разделитель (перфорация) -->
                        <div class="ticket-divider">
                          <div class="qr-placeholder">
                            <div class="qr-pattern"></div>
                          </div>
                        </div>

                        <!-- Правая часть билета (цена и действия) -->
                        <div class="ticket-actions">
                          <span class="ticket-price">{{ ticket.price }} ₽</span>
                          
                          @if (ticket.status === 'valid') {
                            <label class="checkbox-wrapper">
                              <input 
                                type="checkbox" 
                                [checked]="selectedTickets().has(ticket.id)"
                                (change)="toggleTicketSelection(ticket.id, order.id)"
                                [disabled]="isProcessingRefund()"
                              />
                              <span>К возврату</span>
                            </label>
                          }
                        </div>
                      </div>
                    }
                  </div>

                  <!-- Панель управления заказом -->
                  <div class="order-controls">
                    @if (canRefund(order)) {
                      <div class="refund-panel">
                        <div class="refund-info">
                          <span class="refund-count">Выбрано билетов: <strong>{{ getSelectedCountForOrder(order.id) }}</strong></span>
                          <span class="refund-sum">Сумма к возврату: <strong>{{ getSelectedSumForOrder(order) }} ₽</strong></span>
                        </div>
                        <button 
                          tuiButton 
                          appearance="destructive" 
                          size="m"
                          [disabled]="getSelectedCountForOrder(order.id) === 0 || isProcessingRefund()"
                          (click)="processRefund(order)"
                          class="btn-refund"
                        >
                          {{ isProcessingRefund() ? 'Обработка...' : 'Оформить возврат' }}
                        </button>
                      </div>
                    } @else if (order.status === 'refunded' || order.status === 'cancelled') {
                      <div class="info-panel">
                        <span>ℹ️ Заказ {{ order.status === 'refunded' ? 'возвращен' : 'отменен' }}. Средства поступят на ваш счет в течение 3-5 рабочих дней.</span>
                      </div>
                    } @else {
                      <!-- ФИШКА: Показываем, почему возврат недоступен, если заказ оплачен, но билетов нет -->
                      @if (order.status === 'paid' && !canRefund(order)) {
                        <div class="info-panel warning">
                          <span>⚠️ Возврат по этому заказу временно недоступен (все билеты уже использованы или возвращены).</span>
                        </div>
                      }
                    }

                    <!-- ФИШКА: Кнопка скачать весь заказ -->
                    <button tuiButton appearance="flat" size="s" (click)="downloadOrder(order)" class="btn-download">
                      📥 Скачать все билеты (PDF)
                    </button>
                  </div>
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
  private alerts = inject(TuiNotificationService);

  protected readonly orders = signal<Order[]>([]);
  protected readonly isLoading = signal(true);
  protected readonly expandedOrderId = signal<number | null>(null);
  protected readonly selectedTickets = signal<Set<number>>(new Set());
  protected readonly isProcessingRefund = signal(false);

  ngOnInit() { this.loadOrders(); }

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
    if (this.expandedOrderId() !== orderId) return;
    const selected = this.selectedTickets();
    selected.has(ticketId) ? selected.delete(ticketId) : selected.add(ticketId);
    this.selectedTickets.set(new Set(selected));
  }

  // 🔥 ИСПРАВЛЕНИЕ: Более надежная проверка
  canRefund(order: Order): boolean {
    if (order.status !== 'paid') return false;
    // Проверяем, есть ли хотя бы один билет со статусом 'valid' (или 'active', на всякий случай)
    return order.tickets.some(t => t.status === 'valid' || t.status === 'active');
  }

  getSelectedCountForOrder(orderId: number): number {
    let count = 0;
    this.selectedTickets().forEach(id => {
      const order = this.orders().find(o => o.id === orderId);
      if (order?.tickets.some(t => t.id === id)) count++;
    });
    return count;
  }

  getSelectedSumForOrder(order: Order): string {
    let sum = 0;
    this.selectedTickets().forEach(id => {
      const ticket = order.tickets.find(t => t.id === id);
      if (ticket) sum += parseFloat(ticket.price);
    });
    return sum.toFixed(2);
  }

  processRefund(order: Order) {
    const ticketIds = Array.from(this.selectedTickets()).filter(id => 
      order.tickets.some(t => t.id === id && (t.status === 'valid' || t.status === 'active'))
    );

    if (ticketIds.length === 0) return;

    if (!confirm(`Вы уверены, что хотите вернуть ${ticketIds.length} билет(ов)?\nСредства будут возвращены на исходный способ оплаты.`)) {
      return;
    }

    this.isProcessingRefund.set(true);
    
    this.orderService.refundOrder(order.id, ticketIds).subscribe({
      next: (updatedOrder) => {
        this.isProcessingRefund.set(false);
        this.selectedTickets.set(new Set());
        this.expandedOrderId.set(null);
        
        // Обновляем заказ в списке
        this.orders.set(this.orders().map(o => o.id === updatedOrder.id ? updatedOrder : o));
        this.alerts.open('Билеты успешно возвращены! 💸', { appearance: 'success', label: 'Успех' }).subscribe();
      },
      error: (err: any) => {
        this.isProcessingRefund.set(false);
        
        // 🔥 ГЛАВНОЕ ИСПРАВЛЕНИЕ: Мы больше не выводим огромный объект err в консоль.
        // Консоль останется чистой.
        
        // Безопасно извлекаем только текст сообщения от Go-бэкенда
        const backendMessage = err?.error?.message;
        
        let displayMessage = 'Не удалось оформить возврат. Попробуйте позже.';
        
        if (backendMessage) {
          // Бэкенд вернул понятную причину (например, "мероприятие уже прошло")
          displayMessage = backendMessage; 
        } else if (err?.status === 0) {
          displayMessage = 'Нет соединения с сервером. Проверьте интернет.';
        }

        // Показываем аккуратное уведомление Taiga UI в углу экрана
        this.alerts.open(displayMessage, { 
          appearance: 'error', 
          label: 'Возврат отклонен' 
        }).subscribe();
      }
    });
  }


  // 🔥 ФИШКА: Имитация скачивания
  downloadOrder(order: Order) {
    this.alerts.open(`Формирование PDF для заказа #${order.id}... (Демо-режим)`, { appearance: 'info' }).subscribe();
    // В будущем здесь будет: window.open(`/api/v1/me/orders/${order.id}/pdf`, '_blank');
  }

  getStatusLabel(status: string): string {
    const map: Record<string, string> = { 'paid': 'Оплачен', 'refunded': 'Возвращен', 'cancelled': 'Отменен', 'pending': 'Ожидает оплаты' };
    return map[status] || status;
  }

    getTicketStatusLabel(ticketStatus: string, eventStartsAt?: string): string {
        // Если билет действителен, но время события уже прошло
        if (ticketStatus === 'valid' && eventStartsAt) {
        const eventDate = new Date(eventStartsAt);
        const now = new Date();
        
        if (eventDate < now) {
            return '✔️ Событие завершено'; // Или 'Использован', по вашему желанию
        }
        }

        const map: Record<string, string> = { 
        'valid': '✅ Действителен', 
        'returned': '↩️ Возвращен', 
        'used': '✔️ Использован', 
        'cancelled': '❌ Отменен' 
        };
        
        return map[ticketStatus] || ticketStatus;
    }
}