import { inject } from '@angular/core';
import { AbstractControl, AsyncValidatorFn, ValidationErrors } from '@angular/forms';
import { Observable, of, timer } from 'rxjs';
import { switchMap, map, take, tap } from 'rxjs/operators';
import { TitleAvailabilityService } from '../services/title-availability.service';

export function titleUniqueValidator(): AsyncValidatorFn {
  const service = inject(TitleAvailabilityService);

  return (control: AbstractControl): Observable<ValidationErrors | null> => {
    if (!control.value) {
      return of(null);
    }

    return timer(400).pipe(
      switchMap(() => {
        return of(service.checkTitle(control.value)).pipe(
          tap(status => {
            console.log(`[Title Bloom] "${control.value}" -> ${status}`);
          }),
          map(status => {
            if (status === 'taken') {
              return { titleTaken: true };
            }
            return null;
          }),
          take(1)
        );
      })
    );
  };
}