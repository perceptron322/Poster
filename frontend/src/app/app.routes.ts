import { Routes } from '@angular/router';
import { EventListComponent } from './core/features/event-list/event-list.component';
import { EventDetailComponent } from './core/features/event-detail/event-detail.component';

// Импортируйте ваш компонент логина, если он уже создан

export const routes: Routes = [
  { path: '', component: EventListComponent },
  { path: 'events/:id', component: EventDetailComponent },
  // { path: 'login', component: LoginComponent },
  // { path: 'profile', component: ProfileComponent, canActivate: [AuthGuard] },
  { path: '**', redirectTo: '' }
];