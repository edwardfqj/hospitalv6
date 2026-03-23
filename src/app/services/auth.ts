import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { User, UserRole } from '../types';

export interface LoginCredentials {
  ci: string;
  fecha_nacimiento?: string;
  clave?: string;
  tipo: 'paciente' | 'admin';
}

export interface AuthUser {
  id: string;
  ci: string;
  nombre: string;
  fecha_nacimiento: string;
  role: 'PACIENTE' | 'ADMINISTRADOR';
  terminos_aceptados?: number;
}

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private readonly API_BASE_URL = 'http://localhost:3001/api';

  constructor(private http: HttpClient) {}

  login(credentials: LoginCredentials): Observable<AuthUser> {
    return this.http.post<AuthUser>(`${this.API_BASE_URL}/auth/login`, credentials).pipe(
      catchError(error => {
        console.error('Login Error:', error);
        const errorMessage = error.error?.error || 'Error de autenticación';
        return throwError(() => new Error(errorMessage));
      })
    );
  }

  logout(): Observable<void> {
    return this.http.post<void>(`${this.API_BASE_URL}/auth/logout`, {}).pipe(
      catchError(error => {
        console.error('Logout Error:', error);
        return throwError(() => error);
      })
    );
  }

  mapAuthUserToUser(authUser: AuthUser): User {
    return {
      id: authUser.id,
      nombre: authUser.nombre,
      role: authUser.role === 'ADMINISTRADOR' ? UserRole.ADMIN : UserRole.PATIENT,
      terminos_aceptados: authUser.terminos_aceptados
    };
  }
}
