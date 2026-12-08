import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TuiBreadcrumbs } from '@taiga-ui/kit';
import { TuiIcon } from '@taiga-ui/core';

export interface BreadcrumbItem {
  title: string;
  routerLink?: string | any[];
}

@Component({
  selector: 'app-event-breadcrumbs',
  standalone: true,
  imports: [CommonModule, TuiBreadcrumbs, TuiIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav aria-label="Breadcrumb" class="breadcrumbs-nav">
      <tui-icon icon="@tui.chevron-left" style="font-size: 16px; color: var(--text-secondary);"></tui-icon>
      <tui-breadcrumbs 
        [items]="items" 
        [more]="moreTemplate"
        class="breadcrumbs-list">
      </tui-breadcrumbs>
    </nav>

    <ng-template #moreTemplate let-items>
      <span tuiLink>Ещё {{ items.length }}</span>
    </ng-template>
  `,
  styles: [`
    .breadcrumbs-nav { display: flex; align-items: center; gap: 4px; margin-bottom: 16px; color: var(--text-secondary); }
    .breadcrumbs-list { font-size: 14px; }
  `]
})
export class EventBreadcrumbsComponent {
  @Input({ required: true }) items: BreadcrumbItem[] = [];
}