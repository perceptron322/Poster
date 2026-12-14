import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';
import { TuiButton } from '@taiga-ui/core';
import { TuiIcon } from '@taiga-ui/core';

@Component({
  selector: 'app-empty-state', standalone: true,
  imports: [TuiButton, TuiIcon], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="empty-state-container">
      <tui-icon icon="@tui.calendar-x" style="font-size: 64px; color: var(--text-secondary); margin-bottom: 16px;"></tui-icon>
      <h3 class="empty-state-title">{{ title }}</h3>
      <p class="empty-state-description">{{ description }}</p>
      @if (buttonText) {
        <button tuiButton size="m" appearance="primary" (click)="action.emit()">{{ buttonText }}</button>
      }
    </div>
  `,
  styles: [`
    .empty-state-container { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 48px 16px; color: var(--text-secondary); }
    .empty-state-title { margin: 0 0 8px 0; color: var(--text-primary); font-size: 1.5rem; }
    .empty-state-description { margin: 0 0 24px 0; max-width: 400px; line-height: 1.5; }
  `]
})
export class EmptyStateComponent {
  @Input() title = 'Ничего не найдено';
  @Input() description = 'Попробуйте изменить параметры или загляните позже.';
  @Input() buttonText = '';
  @Output() action = new EventEmitter<void>();
}