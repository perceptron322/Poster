import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';

export interface BreadcrumbItem {
  title: string;
  routerLink?: string | any[];
}

@Component({
  selector: 'app-event-breadcrumbs',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav aria-label="Breadcrumb" class="breadcrumbs-nav">
      @for (item of breadcrumbItems; track item.title; let last = $last) {
        @if (!last) {
          <a [routerLink]="item.routerLink" class="crumb">{{ item.title }}</a>
          <span class="sep">/</span>
        } @else {
          <span class="crumb current">{{ item.title }}</span>
        }
      }
    </nav>
  `,
  styles: [`
    .breadcrumbs-nav { display: flex; align-items: center; gap: 4px; margin-bottom: 16px; color: var(--text-secondary, #6e6e73); }
    .crumb { color: inherit; text-decoration: none; }
    .crumb:hover { text-decoration: underline; }
    .crumb.current { color: var(--text-primary, #1d1d1f); font-weight: 500; }
    .sep { opacity: 0.5; }
  `]
})
export class EventBreadcrumbsComponent {
  @Input({ required: true }) set items(value: BreadcrumbItem[]) {
    this.breadcrumbItems = value;
  }
  protected breadcrumbItems: BreadcrumbItem[] = [];
}