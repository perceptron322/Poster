import { ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideAnimations } from '@angular/platform-browser/animations';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http'; // <-- ВАЖНО для HTTP
import { provideTaiga } from '@taiga-ui/core'; // <-- ВАЖНО для TuiAlertService и других компонентов
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    provideAnimations(),
    provideHttpClient(withInterceptorsFromDi()), // Разрешает использование HttpClient в компонентах
    provideTaiga(), // Инициализирует все сервисы Taiga UI, включая TuiAlertService
  ],
};