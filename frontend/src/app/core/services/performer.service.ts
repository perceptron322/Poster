import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';

export interface Performer { id: string; name: string; kind: string; bio?: string; photo?: string; }

@Injectable({ providedIn: 'root' })
export class PerformerService {
  constructor(private api: ApiService) {}
  listPerformers(params?: any): Observable<Performer[]> { return this.api.get<Performer[]>('/performers', params); }
}