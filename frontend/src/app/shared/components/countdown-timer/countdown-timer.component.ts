// src/app/shared/components/countdown-timer/countdown-timer.component.ts
import { Component, Input, OnInit, OnDestroy, ChangeDetectionStrategy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TuiIcon } from '@taiga-ui/core'; // ИСПРАВЛЕНО: добавлен импорт
import { interval, map, takeWhile, tap } from 'rxjs';

@Component({
  selector: 'app-countdown-timer',
  standalone: true,
  imports: [
    CommonModule,
    TuiIcon // ИСПРАВЛЕНО: добавлено в imports
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (isExpired()) {
      <span class="timer expired">
        <tui-icon icon="@tui.clock" style="font-size: 16px; margin-right: 4px;"></tui-icon>
        Время бронирования истекло
      </span>
    } @else {
      <span class="timer">
        <tui-icon icon="@tui.clock" style="font-size: 16px; margin-right: 4px;"></tui-icon>
        Бронь истекает через: <strong>{{ timeLeft() }}</strong>
      </span>
    }
  `,
  styles: [`
    .timer { display: inline-flex; align-items: center; color: #f59e0b; font-size: 14px; font-weight: 500; }
    .timer.expired { color: #ef4444; }
  `]
})
export class CountdownTimerComponent implements OnInit, OnDestroy {
  @Input({ required: true }) set expiresAt(value: string | Date) {
    this.targetDate = new Date(value).getTime();
  }

  protected readonly timeLeft = signal('00:00');
  protected readonly isExpired = signal(false);
  
  private targetDate = 0;
  private subscription: any;

  ngOnInit() {
    this.subscription = interval(1000).pipe(
      map(() => this.targetDate - Date.now()),
      tap(diff => {
        if (diff <= 0) {
          this.isExpired.set(true);
          this.timeLeft.set('00:00');
        } else {
          const minutes = Math.floor(diff / 60000);
          const seconds = Math.floor((diff % 60000) / 1000);
          this.timeLeft.set(
            `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`
          );
        }
      }),
      takeWhile(diff => diff > 0)
    ).subscribe();
  }

  ngOnDestroy() {
    this.subscription?.unsubscribe();
  }
}