// src/app/core/features/order/components/ticket-qr/ticket-qr.component.ts
import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { QRCodeComponent } from 'angularx-qrcode'; // Для standalone используется компонент, а не модуль

@Component({
  selector: 'app-ticket-qr',
  standalone: true,
  imports: [
    QRCodeComponent // ИСПРАВЛЕНО: удалены неиспользуемые TuiCardLarge и TuiTitle
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ticket-container">
      <h3 class="ticket-title">Ваш электронный билет</h3>
      <p class="ticket-hint">Покажите этот QR-код на входе для сканирования</p>
      
      <div class="qr-wrapper">
        <qrcode 
          [qrdata]="qrData" 
          [width]="200" 
          [errorCorrectionLevel]="'M'"
          [colorDark]="'#000000'"
          [colorLight]="'#ffffff'">
        </qrcode>
      </div>
      
      <div class="ticket-id">ID заказа: {{ orderId }}</div>
    </div>
  `,
  styles: [`
    .ticket-container { 
      display: flex; flex-direction: column; align-items: center; 
      padding: 24px; background: white; border-radius: 16px; 
      box-shadow: 0 4px 12px rgba(0,0,0,0.05); text-align: center;
    }
    .ticket-title { margin: 0 0 8px 0; font-size: 1.25rem; font-weight: 600; }
    .ticket-hint { color: var(--text-secondary, #6e6e73); margin-bottom: 16px; font-size: 14px; }
    .qr-wrapper { padding: 16px; background: white; border: 2px dashed #e5e7eb; border-radius: 12px; margin-bottom: 16px; }
    .ticket-id { font-family: monospace; color: var(--text-secondary, #6e6e73); font-size: 12px; letter-spacing: 1px; }
  `]
})
export class TicketQrComponent {
  @Input({ required: true }) orderId = '';
  
  get qrData(): string {
    return `https://poster.app/verify/${this.orderId}`;
  }
}