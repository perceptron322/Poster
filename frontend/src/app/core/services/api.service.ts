import { Injectable } from '@angular/core';
import { HttpClient, HttpParams, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private baseUrl = '/api/v1';

  constructor(private http: HttpClient) {}

  get<T>(url: string, paramsObj?: Record<string, string | number | boolean>): Observable<T> {
    let params = new HttpParams();
    if (paramsObj) {
      Object.keys(paramsObj).forEach(key => {
        params = params.set(key, String(paramsObj[key]));
      });
    }

    return this.http.get<T>(`${this.baseUrl}${url}`, {
      withCredentials: true,
      params: params
    });
  }

  post<T>(url: string, body?: any, headers?: HttpHeaders): Observable<T> {
    return this.http.post<T>(`${this.baseUrl}${url}`, body, {
      withCredentials: true,
      headers: headers
    });
  }

  put<T>(url: string, body?: any, headers?: HttpHeaders): Observable<T> {
    return this.http.put<T>(`${this.baseUrl}${url}`, body, {
      withCredentials: true,
      headers: headers
    });
  }
  patch<T>(url: string, body?: any, headers?: HttpHeaders): Observable<T> {
    return this.http.patch<T>(`${this.baseUrl}${url}`, body, { withCredentials: true, headers });
  }

  delete<T>(url: string, headers?: HttpHeaders): Observable<T> {
    return this.http.delete<T>(`${this.baseUrl}${url}`, { withCredentials: true, headers });
  }
}