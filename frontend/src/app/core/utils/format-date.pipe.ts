import { Pipe, PipeTransform } from '@angular/core';
@Pipe({ name: 'formatEventDate', standalone: true })
export class FormatEventDatePipe implements PipeTransform {
  transform(isoDateString: string | null): string {
    if (!isoDateString) return 'Дата уточняется';
    const date = new Date(isoDateString);
    const months = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
    return `${date.getDate()} ${months[date.getMonth()]}, ${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
  }
}