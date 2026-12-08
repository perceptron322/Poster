import { Routes } from '@angular/router';
import { EventListComponent } from './core/features/event-list/event-list.component';
import { EventDetailComponent } from './core/features/event-detail/event-detail.component';
import { LoginComponent } from './core/features/auth/login.component';
import { RegisterComponent } from './core/features/auth/register.component';
import { ProfileComponent } from './core/features/profile/profile.component';

export const routes: Routes = [
  { path: '', component: EventListComponent },
  { path: 'events/:id', component: EventDetailComponent },
  { path: 'login', component: LoginComponent },
  { path: 'register', component: RegisterComponent },
  { path: 'profile', component: ProfileComponent },
  { path: '**', redirectTo: '' }
];