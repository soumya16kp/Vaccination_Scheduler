const BASE = 'http://localhost:3001/api';

export interface Child {
  id: string; name: string; dob: string;
  gender: string; guardian: string; created_at: string;
}

export interface VaccineDef {
  id: string; name: string; series_id: string; dose_order: number;
  min_age_days: number; max_age_days: number; max_interval_days: number;
  min_interval_days: number; priority: string; catch_up_eligible: number;
  dependency_type: string; notes: string;
}

export interface ScheduleNode {
  id: string; child_id: string; vaccine_id: string; name: string;
  state: string; calculated_start: string; calculated_end: string;
  original_start: string; actual_date?: string; drift_reason: string;
  dose_order: number; min_age_days: number; max_age_days: number;
  max_interval_days: number; min_interval_days: number;
  priority: string; catch_up_eligible: number; dependency_type: string;
  notes: string; series_id: string;
}

async function req<T>(url: string, options?: RequestInit): Promise<T> {
  const r = await fetch(BASE + url, { headers: { 'Content-Type': 'application/json' }, ...options });
  return r.json();
}

// Children
export const getChildren = () => req<Child[]>('/children');
export const createChild = (data: Omit<Child, 'created_at'>) =>
  req<{ success: boolean }>('/children', { method: 'POST', body: JSON.stringify(data) });
export const updateChild = (id: string, data: Partial<Child>) =>
  req<{ success: boolean }>(`/children/${id}`, { method: 'PUT', body: JSON.stringify(data) });
export const deleteChild = (id: string) =>
  req<{ success: boolean }>(`/children/${id}`, { method: 'DELETE' });

// Vaccines
export const getVaccines = () => req<VaccineDef[]>('/vaccines');
export const createVaccine = (data: VaccineDef) =>
  req<{ success: boolean }>('/vaccines', { method: 'POST', body: JSON.stringify(data) });
export const updateVaccine = (id: string, data: Partial<VaccineDef>) =>
  req<{ success: boolean }>(`/vaccines/${id}`, { method: 'PUT', body: JSON.stringify(data) });
export const deleteVaccine = (id: string) =>
  req<{ success: boolean }>(`/vaccines/${id}`, { method: 'DELETE' });

// Schedule
export const getSchedule = (childId: string) => req<ScheduleNode[]>(`/schedule/${childId}`);
export const recordAction = (childId: string, scheduleId: string, date: string, action: string) =>
  req<{ success: boolean; schedule: ScheduleNode[] }>('/record-action', {
    method: 'POST', body: JSON.stringify({ childId, scheduleId, date, action })
  });
export const resetSchedule = (childId: string) =>
  req<{ success: boolean; schedule: ScheduleNode[] }>('/reset-schedule', {
    method: 'POST', body: JSON.stringify({ childId })
  });
