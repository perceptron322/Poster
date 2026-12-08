import { Pipe, PipeTransform } from '@angular/core';
import { TuiDay } from '@taiga-ui/cdk';

@Pipe({
  name: 'formatEventDate',
  standalone: true,
})
export class FormatEventDatePipe implements PipeTransform {
  transform(isoDateString: string | null): string {
    if (!isoDateString) return 'Дата уточняется';
    
    const date = new Date(isoDateString);
    const day = TuiDay.fromLocalNativeDate(date);
    
    // Формат: "25 дек, 19:00"
    const monthNames = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
    const hours = date.getHours().toString().padStart(2, '0');
    const minutes = date.getMinutes().toString().padStart(2, '0');
    
    return `${day.day} ${monthNames[day.month]}, ${hours}:${minutes}`;
  }
}