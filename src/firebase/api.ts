import { auth } from './client';
const API_BASE = ''; 
export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  if (!path.startsWith('/api/')) throw new Error('Invalid API path');
  const headers = new Headers(init?.headers);
  if (auth.currentUser) headers.set('X-Firebase-Auth', await auth.currentUser.getIdToken());
  return fetch(`${API_BASE}${path}`, {...init, headers});
}
