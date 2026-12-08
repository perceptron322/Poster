import { TuiRoot } from '@taiga-ui/core';
import { Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, TuiRoot],
  template: `
    <tui-root>
      <h1 style="text-align: center; color: #1976d2; margin-top: 20px; font-family: sans-serif;">
        ✅ Angular + Taiga UI успешно запущены!
      </h1>

      <router-outlet></router-outlet>
    </tui-root>
  `,
  styles: [],
})
export class App {
  protected readonly title = signal('frontend');
}