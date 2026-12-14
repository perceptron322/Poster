import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { QRCodeComponent } from 'angularx-qrcode';

@Component({
  selector: 'app-ticket-qr', standalone: true,
  imports: [QRCodeComponent], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ticket-container">
      <h3 class="ticket-title">Ваш электронный билет</h3>
      <p class="ticket-hint">Покажите этот QR-код на входе</p>
      <div class="qr-wrapper">
        <qrcode [qrdata]="qrData" [width]="180" [errorCorrectionLevel]="'M'"></qrcode>
      </div>
      <div class="ticket-id">ID: {{ orderId }}</div>
    </div>
  `,
  styles: [`
    .ticket-container { display: flex; flex-direction: column; align-items: center; padding: 24px; background: white; border-radius: 16px; box-shadow: 0 4px 12px rgba(0,0,0,0.05); text-align: center; }
    .ticket-title { margin: 0 0 8px 0; font-size: 1.25rem; }
    .ticket-hint { color: var(--text-secondary); margin-bottom: 16px; font-size: 14px; }
    .qr-wrapper { padding: 12px; background: white; border: 2px dashed #e5e7eb; border-radius: 12px; margin-bottom: 12px; }
    .ticket-id { font-family: monospace; color: var(--text-secondary); font-size: 12px; }
  `]
})
export class TicketQrComponent {
  @Input({ required: true }) orderId = '';
  get qrData(): string { return `https://poster.app/verify/${this.orderId}`; }
}