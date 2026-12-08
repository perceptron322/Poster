import { Routes } from '@angular/router';
import { organizerGuard } from './core/guards/organizer.guard';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./features/event/pages/event-list/event-list.page').then(m => m.EventListPage) },
  { path: 'login', loadComponent: () => import('./features/auth/pages/login/login.component').then(m => m.LoginComponent) },
  { path: 'register', loadComponent: () => import('./features/auth/pages/register/register.component').then(m => m.RegisterComponent) },
  
  // 🔒 Защищённые роуты организатора (Lazy Loading + Guard)
  {
    path: 'organizer',
    canActivate: [organizerGuard],
    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      { 
        path: 'dashboard', 
        loadComponent: () => import('./features/organizer/pages/dashboard/organizer-dashboard.page').then(m => m.OrganizerDashboardPage)
      },
      { 
        path: 'events/create', 
        loadComponent: () => import('./features/organizer/pages/event-form/event-form.page').then(m => m.EventFormPage)
      },
      { 
        path: 'events/:id/edit', 
        loadComponent: () => import('./features/organizer/pages/event-form/event-form.page').then(m => m.EventFormPage)
      },
      { 
        path: 'events/:id/orders', 
        loadComponent: () => import('./features/organizer/pages/event-orders/event-orders.page').then(m => m.EventOrdersPage)
      },
    ]
  },
  
  { path: '**', redirectTo: '' }
];