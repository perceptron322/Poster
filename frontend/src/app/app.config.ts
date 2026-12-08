import { ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideAnimations } from '@angular/platform-browser/animations'; // <-- ДОБАВИТЬ ЭТОТ ИМПОРТ
import { provideTaiga } from '@taiga-ui/core';
import { routes } from './app.routes';
import { credentialsInterceptor } from './core/interceptors/credentials.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    provideHttpClient(withInterceptors([credentialsInterceptor])),
    provideAnimations(), // <-- ДОБАВИТЬ ЭТОТ ПРОВАЙДЕР (обязательно для Taiga UI)
    provideTaiga(),
  ]
};