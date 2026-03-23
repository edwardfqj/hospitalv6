import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';

export interface ApiResponse<T> {
  data?: T;
  error?: string;
  success?: boolean;
}

export interface CitaData {
  medi_id: string;
  pers_id: string;
  espe_id: number;
  cita_fecha: string;
  cita_tiempo: number;
}

@Injectable({
  providedIn: 'root'
})
export class ApiService {
  private readonly API_BASE_URL = 'http://localhost:3001/api';

  constructor(private http: HttpClient) {}

  // Especialidades
  getEspecialidades(): Observable<any[]> {
    return this.http.get<any[]>(`${this.API_BASE_URL}/especialidades`).pipe(
      catchError(this.handleError)
    );
  }

  // Médicos
  getMedicos(especialidadId?: string): Observable<any[]> {
    const url = especialidadId 
      ? `${this.API_BASE_URL}/medicos/${especialidadId}`
      : `${this.API_BASE_URL}/medicos`;
    return this.http.get<any[]>(url).pipe(
      catchError(this.handleError)
    );
  }

  // Agenda
  getAgenda(medicoId: string): Observable<any[]> {
    return this.http.get<any[]>(`${this.API_BASE_URL}/agenda/${medicoId}`).pipe(
      catchError(this.handleError)
    );
  }

  // Jornadas
  getJornadas(agendaId: string): Observable<any[]> {
    return this.http.get<any[]>(`${this.API_BASE_URL}/jornadas/${agendaId}`).pipe(
      catchError(this.handleError)
    );
  }

  // Persona
  getPersonaByCI(ci: string): Observable<any> {
    return this.http.get<any>(`${this.API_BASE_URL}/persona/${ci}`).pipe(
      catchError(error => {
        if (error.status === 404) {
          return throwError(() => null);
        }
        return this.handleError(error);
      })
    );
  }

  // Citas
  createCita(citaData: any): Observable<any> {
    return this.http.post<any>(`${this.API_BASE_URL}/citas`, citaData).pipe(
      catchError(this.handleError)
    );
  }

  getCitasByPersona(persId: string): Observable<any[]> {
    return this.http.get<any[]>(`${this.API_BASE_URL}/citas/persona/${persId}`).pipe(
      catchError(this.handleError)
    );
  }

  cancelCita(citaId: string): Observable<any> {
    return this.http.delete<any>(`${this.API_BASE_URL}/citas/${citaId}`).pipe(
      catchError(this.handleError)
    );
  }

  // Check if patient has completed citas (for warning before cancel)
  hasCompletedCitas(persId: string): Observable<{hasCompletedCitas: boolean, count: number}> {
    return this.http.get<{hasCompletedCitas: boolean, count: number}>(`${this.API_BASE_URL}/pacientes/${persId}/has-completed-citas`).pipe(
      catchError(this.handleError)
    );
  }

  // Get all patients with habilitado status (admin)
  getPacientes(search?: string): Observable<any[]> {
    let url = `${this.API_BASE_URL}/admin/pacientes`;
    if (search && search.trim()) {
      url += `?search=${encodeURIComponent(search.trim())}`;
    }
    return this.http.get<any[]>(url).pipe(
      catchError(this.handleError)
    );
  }

  // Update patient habilitado status (admin)
  updatePacienteHabilitado(persId: string, habilitado: number): Observable<any> {
    return this.http.put<any>(`${this.API_BASE_URL}/admin/pacientes/${persId}/habilitado`, { habilitado }).pipe(
      catchError(this.handleError)
    );
  }

  // Get doctor schedules
  getDoctorSchedules(medicoId: string): Observable<any[]> {
    return this.http.get<any[]>(`${this.API_BASE_URL}/schedules/${medicoId}`).pipe(
      catchError(this.handleError)
    );
  }

  // Generate available slots for a doctor
  getDoctorSlots(medicoId: string, startDate?: string, endDate?: string): Observable<any[]> {
    let url = `${this.API_BASE_URL}/slots/${medicoId}`;
    const params = new URLSearchParams();
    if (startDate) params.append('start_date', startDate);
    if (endDate) params.append('end_date', endDate);
    if (params.toString()) url += `?${params.toString()}`;
    
    return this.http.get<any[]>(url).pipe(
      catchError(this.handleError)
    );
  }

  // Health check
  healthCheck(): Observable<any> {
    return this.http.get<any>(`${this.API_BASE_URL}/health`).pipe(
      catchError(this.handleError)
    );
  }

  // Get patient's last subsecuente appointment
  getUltimaCitaSubsecuente(persId: string): Observable<any> {
    return this.http.get<any>(`${this.API_BASE_URL}/pacientes/${persId}/ultima-cita`).pipe(
      catchError(this.handleError)
    );
  }

  // ============ ADMIN ENDPOINTS ============

  // Search doctors with optional search parameter
  getAdminMedicos(search?: string): Observable<any[]> {
    let url = `${this.API_BASE_URL}/admin/medicos`;
    if (search && search.trim()) {
      url += `?search=${encodeURIComponent(search.trim())}`;
    }
    return this.http.get<any[]>(url).pipe(
      catchError(this.handleError)
    );
  }

  // Create new agenda
  createAgenda(medi_id: string, fecha_inicio: string, fecha_fin: string, duracion_cita: number): Observable<any> {
    return this.http.post<any>(`${this.API_BASE_URL}/admin/agendas`, { medi_id, fecha_inicio, fecha_fin, duracion_cita }).pipe(
      catchError(this.handleError)
    );
  }

  // Get agendas by doctor
  getAgendasByMedico(medi_id: string): Observable<any[]> {
    return this.http.get<any[]>(`${this.API_BASE_URL}/admin/agendas/${medi_id}`).pipe(
      catchError(this.handleError)
    );
  }

  // Delete agenda
  deleteAgenda(agen_id: number): Observable<any> {
    return this.http.delete<any>(`${this.API_BASE_URL}/admin/agendas/${agen_id}`).pipe(
      catchError(this.handleError)
    );
  }

  // Delete jornada
  deleteJornada(jorn_id: number): Observable<any> {
    return this.http.delete<any>(`${this.API_BASE_URL}/admin/jornadas/${jorn_id}`).pipe(
      catchError(this.handleError)
    );
  }

  // Create new jornada
  createJornada(agen_id: number, dia_id: number, hora_inicio: string, hora_fin: string, espe_id?: number, cons_id?: number): Observable<any> {
    return this.http.post<any>(`${this.API_BASE_URL}/admin/jornadas`, { agen_id, dia_id, hora_inicio, hora_fin, espe_id, cons_id }).pipe(
      catchError(this.handleError)
    );
  }

  // Get jornadas by agenda
  getJornadasByAgenda(agen_id: number): Observable<any[]> {
    return this.http.get<any[]>(`${this.API_BASE_URL}/admin/jornadas/${agen_id}`).pipe(
      catchError(this.handleError)
    );
  }

  // Enable doctor schedules with percentage (simplified)
  habilitarHorarios(medi_id: string, porcentaje: number): Observable<any> {
    return this.http.post<any>(`${this.API_BASE_URL}/admin/habilitar-horarios`, { medi_id, porcentaje }).pipe(
      catchError(this.handleError)
    );
  }

  // Admin cancel cita (change status to 5 - Cancelada)
  adminCancelCita(cita_id: string, motivo?: string): Observable<any> {
    return this.http.put<any>(`${this.API_BASE_URL}/admin/citas/${cita_id}/cancelar`, { motivo }).pipe(
      catchError(this.handleError)
    );
  }

  // Get patient notifications (cancelled citas)
  getPacienteNotificaciones(pers_id: string): Observable<any> {
    return this.http.get<any>(`${this.API_BASE_URL}/pacientes/${pers_id}/notificaciones`).pipe(
      catchError(this.handleError)
    );
  }

  // Mark notifications as read
  markNotificationsAsRead(pers_id: string): Observable<any> {
    return this.http.put<any>(`${this.API_BASE_URL}/pacientes/${pers_id}/notificaciones/leer`, {}).pipe(
      catchError(this.handleError)
    );
  }

  // Get citas by paciente
  getCitasByPaciente(pers_id: string): Observable<any[]> {
    return this.http.get<any[]>(`${this.API_BASE_URL}/citas/paciente/${pers_id}`).pipe(
      catchError(this.handleError)
    );
  }

  // Get citas by medico for admin
  getCitasByMedico(medi_id: string): Observable<any[]> {
    return this.http.get<any[]>(`${this.API_BASE_URL}/admin/citas/${medi_id}`).pipe(
      catchError(this.handleError)
    );
  }

  // Aceptar términos y condiciones
  aceptarTerminos(pers_id: number): Observable<any> {
    return this.http.post<any>(`${this.API_BASE_URL}/paciente/aceptar-terminos`, { pers_id }).pipe(
      catchError(this.handleError)
    );
  }

  private handleError(error: any): Observable<never> {
    console.error('API Error:', error);
    const errorMessage = error.error?.error || error.message || 'Unknown error occurred';
    return throwError(() => new Error(errorMessage));
  }
}
