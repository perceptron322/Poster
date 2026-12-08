import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { TuiButton, TuiIcon } from '@taiga-ui/core';

@Component({
  selector: 'app-location-map-link',
  standalone: true,
  imports: [TuiButton, TuiIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (locationName || address) {
      <a 
        [href]="yandexMapsUrl" 
        target="_blank" 
        rel="noopener noreferrer"
        tuiButton 
        appearance="outline" 
        size="m"
        class="map-link">
        <tui-icon icon="@tui.map-pin" style="font-size: 20px;"></tui-icon>
        <span class="map-text">
          <span class="map-label">Место проведения:</span>
          <span class="map-value">{{ locationName || address }}</span>
        </span>
        <tui-icon icon="@tui.external-link" style="font-size: 16px; margin-left: auto;"></tui-icon>
      </a>
    }
  `,
  styles: [`
    .map-link {
      display: flex; align-items: center; gap: 12px; width: 100%;
      text-decoration: none; justify-content: flex-start;
      border: 1px solid var(--bg-elevated); background: var(--bg-surface);
    }
    .map-text { display: flex; flex-direction: column; text-align: left; flex: 1; }
    .map-label { font-size: 12px; color: var(--text-secondary); }
    .map-value { font-size: 15px; font-weight: 500; color: var(--text-primary); }
  `]
})
export class LocationMapLinkComponent {
  @Input() locationName = '';
  @Input() address = '';

  // Формируем ссылку на Яндекс.Карты с поисковым запросом
  get yandexMapsUrl(): string {
    const query = encodeURIComponent(`${this.locationName} ${this.address}`);
    return `https://yandex.ru/maps/?text=${query}`;
  }
}