import { getBasePath, getLoginUrl } from './basepath';

function getApiBase(): string {
  if (typeof window === 'undefined') return '/api';
  const base = getBasePath();
  return `${window.location.origin}${base}/api`;
}

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('token');
}

export function setToken(token: string) {
  localStorage.setItem('token', token);
}

export function clearToken() {
  localStorage.removeItem('token');
}

function redirectToLogin() {
  if (typeof window !== 'undefined') {
    window.location.href = getLoginUrl();
  }
}

async function request(path: string, options: RequestInit = {}): Promise<any> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const apiBase = getApiBase();
  const res = await fetch(`${apiBase}${path}`, { ...options, headers });

  if (res.status === 401) {
    clearToken();
    redirectToLogin();
    throw new Error('Unauthorized');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export const api = {
  // Auth
  login: (username: string, password: string) =>
    request('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  setup: (username: string, password: string) =>
    request('/auth/setup', { method: 'POST', body: JSON.stringify({ username, password }) }),
  checkAuth: () => request('/auth/check'),
  me: () => request('/auth/me'),

  // Dashboard & System
  dashboard: () => request('/dashboard'),
  system: () => request('/system'),
  systemInterfaces: () => request('/system/interfaces'),

  // Tunnel Instances
  listInstances: () => request('/instances'),
  createInstance: (data: any) => request('/instances', { method: 'POST', body: JSON.stringify(data) }),
  getInstance: (id: number) => request(`/instances/${id}`),
  updateInstance: (id: number, data: any) => request(`/instances/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteInstance: (id: number) => request(`/instances/${id}`, { method: 'DELETE' }),

  // Instance Control & Telemetry
  instanceStart: (id: number) => request(`/instances/${id}/start`, { method: 'POST' }),
  instanceStop: (id: number) => request(`/instances/${id}/stop`, { method: 'POST' }),
  instanceRestart: (id: number) => request(`/instances/${id}/restart`, { method: 'POST' }),
  instanceAutoStart: (id: number, enabled: boolean) =>
    request(`/instances/${id}/autostart`, { method: 'PUT', body: JSON.stringify({ enabled }) }),
  instanceStatus: (id: number) => request(`/instances/${id}/status`),
  instanceStats: (id: number) => request(`/instances/${id}/stats`),
  instancePeerConfig: (id: number) => request(`/instances/${id}/peer-config`),

  // Instance Spoof IPs
  getInstanceSpoofIPs: (id: number) => request(`/instances/${id}/spoof-ips`),
  setInstanceSpoofIPs: (id: number, content: string) =>
    request(`/instances/${id}/spoof-ips`, { method: 'PUT', body: JSON.stringify({ content }) }),

  // Tester
  testerStart: (data: any) => request('/tester/start', { method: 'POST', body: JSON.stringify(data) }),
  testerStatus: () => request('/tester/status'),
  testerStop: () => request('/tester/stop', { method: 'POST' }),
  testerResults: () => request('/tester/results'),
  testerDownloadUrl: () => `${getApiBase()}/tester/download?token=${getToken()}`,
  testerApply: (id: number) => request(`/tester/apply/${id}`, { method: 'POST' }),
  testerUpload: async (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    const token = getToken();
    const res = await fetch(`${getApiBase()}/tester/upload`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    return data;
  },

  // Settings
  changePassword: (oldPassword: string, newPassword: string) =>
    request('/settings/password', { method: 'PUT', body: JSON.stringify({ old_password: oldPassword, new_password: newPassword }) }),
};
