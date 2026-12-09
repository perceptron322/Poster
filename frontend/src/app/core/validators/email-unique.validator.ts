// frontend/src/app/core/validators/email-unique.validator.ts

import { inject } from '@angular/core';
import { AbstractControl, AsyncValidatorFn, ValidationErrors } from '@angular/forms';
import { Observable, of, timer } from 'rxjs';
import { map, switchMap, catchError, take, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { EmailAvailabilityService } from '../services/email-availability.service';

export function emailUniqueValidator(): AsyncValidatorFn {
  const service = inject(EmailAvailabilityService);

  return (control: AbstractControl): Observable<ValidationErrors | null> => {
    if (!control.value) {
      return of(null);
    }

    // Debounce 400мс — ждем, пока пользователь закончит печатать
    return timer(400).pipe(
      switchMap(() => {
        const status = service.checkEmail(control.value);

        switch (status) {
          case 'taken':
            // Ложноположительное срабатывание возможно, но лучше перестраховаться
            return of({ emailTaken: true });
          case 'available':
            // Фильтр Блума не допускает ложноотрицательных — email точно свободен
            return of(null);
          case 'unknown':
          default:
            // Фильтр не загружен — пропускаем валидацию
            return of(null);
        }
      }),
      take(1)
    );
  };
}