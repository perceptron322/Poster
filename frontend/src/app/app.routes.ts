import { Routes } from '@angular/router';
import { organizerGuard } from './core/guards/organizer.guard';

// Ваши существующие компоненты (оставляем как есть, чтобы не ломать текущую логику)
import { EventListComponent } from './core/features/event-list/event-list.component';
import { EventDetailComponent } from './core/features/event-detail/event-detail.component';
import { LoginComponent } from './core/features/auth/login.component';
import { RegisterComponent } from './core/features/auth/register.component';
import { ProfileComponent } from './core/features/profile/profile.component';
import { MyOrdersPage } from './features/customer/my-orders/my-orders.page';

export const routes: Routes = [
  // ==========================================
  // 1. ПУБЛИЧНЫЕ И ПОЛЬЗОВАТЕЛЬСКИЕ МАРШРУТЫ
  // ==========================================
  { path: '', component: EventListComponent },
  { path: 'events/:id', component: EventDetailComponent },
  { path: 'login', component: LoginComponent },
  { path: 'register', component: RegisterComponent }, // <-- РЕГИСТРАЦИЯ РАБОТАЕТ ЗДЕСЬ
  { path: 'profile', component: ProfileComponent },

  // ==========================================
  // 2. КАБИНЕТ ОРГАНИЗАТОРА (Защищено Guard'ом)
  // ==========================================
  {
    path: 'organizer',
    canActivate: [organizerGuard],
    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      // Примечание: убедитесь, что эти файлы действительно созданы по этим путям,
      // иначе будет ошибка при ленивой загрузке.
      { path: 'dashboard', loadComponent: () => import('./features/organizer/pages/dashboard/organizer-dashboard.page').then(m => m.OrganizerDashboardPage) },
      { path: 'events/create', loadComponent: () => import('./features/organizer/pages/event-form/event-form.page').then(m => m.EventFormPage) },
      { path: 'events/:id/edit', loadComponent: () => import('./features/organizer/pages/event-form/event-form.page').then(m => m.EventFormPage) },
    ]
  },

    {
    path: 'profile',
    canActivate: [/* ваш auth guard, если есть */],
    children: [
        { path: '', redirectTo: 'orders', pathMatch: 'full' },
        { path: 'orders', component: MyOrdersPage }
    ]
    },

  // ==========================================
  // 3. ЗАГЛУШКА ДЛЯ НЕИЗВЕСТНЫХ ПУТЕЙ
  // ==========================================
  { path: '**', redirectTo: '' }
];