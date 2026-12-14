import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map, take } from 'rxjs';
import { AuthService } from '../services/auth.service'; // Убедитесь, что путь верный

export const organizerGuard: CanActivateFn = () => {
  const authService = inject(AuthService);
  const router = inject(Router);
  return authService.currentUser$.pipe(
    take(1),
    map(user => {
      // Предполагаем, что у пользователя есть поле role. Адаптируйте под вашу модель.
      if (user && (user as any).role === 'organizer') return true;
      return router.createUrlTree(['/login'], { queryParams: { returnUrl: router.url } });
    })
  );
};