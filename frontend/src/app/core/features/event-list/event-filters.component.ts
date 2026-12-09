import { Component, Input, Output, EventEmitter, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { EventFilters } from '../../services/event.service';

@Component({
  selector: 'app-event-filters',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="filters-container">
      <div class="filters-header">
        <h3>🔍 Фильтры</h3>
        <button class="btn-reset" (click)="resetFilters()">Сбросить</button>
      </div>

      <div class="filters-grid">
        <!-- Поиск -->
        <div class="filter-group">
          <label>Поиск</label>
          <input
            type="text"
            [(ngModel)]="filters.search"
            placeholder="Название мероприятия..."
            (ngModelChange)="onFilterChange()"
            class="filter-input"
          />
        </div>

        <!-- Тип -->
        <div class="filter-group">
          <label>Тип мероприятия</label>
          <select [(ngModel)]="filters.type" (ngModelChange)="onFilterChange()" class="filter-select">
            <option value="">Все типы</option>
            <option value="concert">Концерт</option>
            <option value="theater">Спектакль</option>
            <option value="exhibition">Выставка</option>
            <option value="festival">Фестиваль</option>
            <option value="sport">Спорт</option>
          </select>
        </div>

        <!-- Дата -->
        <div class="filter-group">
          <label>Период</label>
          <select [(ngModel)]="selectedPeriod" (ngModelChange)="onPeriodChange()" class="filter-select">
            <option value="">Любая дата</option>
            <option value="today">Сегодня</option>
            <option value="week">Эта неделя</option>
            <option value="month">Этот месяц</option>
            <option value="custom">Выбрать диапазон</option>
          </select>
        </div>

        <!-- Диапазон дат (показывается только при выборе "custom") -->
        @if (selectedPeriod === 'custom') {
          <div class="filter-group">
            <label>С даты</label>
            <input
              type="date"
              [(ngModel)]="filters.dateFrom"
              (ngModelChange)="onFilterChange()"
              class="filter-input"
            />
          </div>
          <div class="filter-group">
            <label>По дату</label>
            <input
              type="date"
              [(ngModel)]="filters.dateTo"
              (ngModelChange)="onFilterChange()"
              class="filter-input"
            />
          </div>
        }

        <!-- Цена -->
        <div class="filter-group">
          <label>Цена от (₽)</label>
          <input
            type="number"
            [(ngModel)]="filters.priceMin"
            placeholder="0"
            (ngModelChange)="onFilterChange()"
            class="filter-input"
            min="0"
          />
        </div>

        <div class="filter-group">
          <label>Цена до (₽)</label>
          <input
            type="number"
            [(ngModel)]="filters.priceMax"
            placeholder="∞"
            (ngModelChange)="onFilterChange()"
            class="filter-input"
            min="0"
          />
        </div>

        <!-- Локация -->
        <div class="filter-group">
          <label>Площадка</label>
          <select [(ngModel)]="filters.locationId" (ngModelChange)="onFilterChange()" class="filter-select">
            <option [value]="null">Все площадки</option>
            @for (loc of locations; track loc.id) {
              <option [value]="loc.id">{{ loc.name }}</option>
            }
          </select>
        </div>

        <!-- Жанр -->
        <div class="filter-group">
          <label>Жанр</label>
          <input
            type="text"
            [(ngModel)]="filters.genre"
            placeholder="Например: jazz, rock"
            (ngModelChange)="onFilterChange()"
            class="filter-input"
          />
        </div>

        <!-- Сортировка -->
        <div class="filter-group">
          <label>Сортировка</label>
          <select [(ngModel)]="sortBy" (ngModelChange)="onSortChange()" class="filter-select">
            <option value="date-asc">По дате (сначала ближайшие)</option>
            <option value="date-desc">По дате (сначала дальние)</option>
            <option value="price-asc">По цене (дешевле)</option>
            <option value="price-desc">По цене (дороже)</option>
            <option value="popularity-desc">По популярности</option>
          </select>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .filters-container {
      background: white;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 20px;
      margin-bottom: 24px;
    }

    .filters-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 20px;
      padding-bottom: 16px;
      border-bottom: 1px solid #f1f5f9;

      h3 {
        margin: 0;
        font-size: 1.125rem;
        font-weight: 600;
        color: #0f172a;
      }

      .btn-reset {
        background: none;
        border: none;
        color: #64748b;
        font-size: 0.875rem;
        cursor: pointer;
        padding: 6px 12px;
        border-radius: 6px;
        transition: all 0.2s;

        &:hover {
          background: #f1f5f9;
          color: #0f172a;
        }
      }
    }

    .filters-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
      gap: 16px;
    }

    .filter-group {
      display: flex;
      flex-direction: column;
      gap: 6px;

      label {
        font-size: 0.875rem;
        font-weight: 500;
        color: #334155;
      }
    }

    .filter-input,
    .filter-select {
      padding: 8px 12px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      font-size: 0.95rem;
      color: #0f172a;
      background: white;
      transition: all 0.2s;

      &:hover {
        border-color: #94a3b8;
      }

      &:focus {
        outline: none;
        border-color: #4f46e5;
        box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.1);
      }
    }

    .filter-select {
      cursor: pointer;
    }
  `]
})
export class EventFiltersComponent implements OnInit {
  @Input() locations: { id: number; name: string }[] = [];
  @Output() filtersChange = new EventEmitter<EventFilters>();

  filters: EventFilters = {};
  selectedPeriod = '';
  sortBy = 'date-asc';

  ngOnInit() {
    // Устанавливаем默认排序 по дате (сначала ближайшие)
    this.filters.sortBy = 'date';
    this.filters.sortOrder = 'asc';
  }

  onFilterChange() {
    this.emitFilters();
  }

  onPeriodChange() {
    const now = new Date();
    const today = now.toISOString().split('T')[0];

    switch (this.selectedPeriod) {
      case 'today':
        this.filters.dateFrom = today;
        this.filters.dateTo = today;
        break;
      case 'week':
        const weekEnd = new Date(now);
        weekEnd.setDate(weekEnd.getDate() + 7);
        this.filters.dateFrom = today;
        this.filters.dateTo = weekEnd.toISOString().split('T')[0];
        break;
      case 'month':
        const monthEnd = new Date(now);
        monthEnd.setMonth(monthEnd.getMonth() + 1);
        this.filters.dateFrom = today;
        this.filters.dateTo = monthEnd.toISOString().split('T')[0];
        break;
      case 'custom':
        // Не устанавливаем даты, пользователь выберет сам
        break;
      default:
        this.filters.dateFrom = undefined;
        this.filters.dateTo = undefined;
    }

    this.emitFilters();
  }

  onSortChange() {
    const [field, order] = this.sortBy.split('-');
    this.filters.sortBy = field as 'date' | 'price' | 'popularity';
    this.filters.sortOrder = order as 'asc' | 'desc';
    this.emitFilters();
  }

  resetFilters() {
    this.filters = {
      sortBy: 'date',
      sortOrder: 'asc'
    };
    this.selectedPeriod = '';
    this.sortBy = 'date-asc';
    this.emitFilters();
  }

  private emitFilters() {
    this.filtersChange.emit({ ...this.filters });
  }
}