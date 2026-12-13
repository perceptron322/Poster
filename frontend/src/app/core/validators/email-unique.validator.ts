import { inject } from '@angular/core';
import { AbstractControl, AsyncValidatorFn, ValidationErrors } from '@angular/forms';
import { Observable, from, of, timer } from 'rxjs';
import { switchMap, map, take, tap } from 'rxjs/operators';
import { EmailAvailabilityService } from '../services/email-availability.service';

export function emailUniqueValidator(): AsyncValidatorFn {
  const service = inject(EmailAvailabilityService);

  return (control: AbstractControl): Observable<ValidationErrors | null> => {
    if (!control.value) {
      return of(null);
    }

    return timer(400).pipe(
      switchMap(() => {
        return from(service.checkEmail(control.value)).pipe(
          tap(status => {
            // 🔥 ОТЛАДКА: Вы увидите это в консоли браузера (F12)
            console.log(`[Bloom Debug] Email: "${control.value}" -> Статус: ${status}`);
          }),
          map(status => {
            if (status === 'taken') {
              return { emailTaken: true };
            }
            return null;
          }),
          take(1)
        );
      })
    );
  };
}