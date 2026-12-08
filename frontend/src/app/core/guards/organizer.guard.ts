import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map, take } from 'rxjs';
import { AuthService } from '../services/auth.service';

export const organizerGuard: CanActivateFn = () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  return authService.currentUser$.pipe(
    take(1),
    map(user => {
      if (user && user.role === 'organizer') {
        return true;
      }
      // Если пользователь не авторизован или не организатор — редирект
      return router.createUrlTree(['/login'], {
        queryParams: { returnUrl: router.url }
      });
    })
  );
};