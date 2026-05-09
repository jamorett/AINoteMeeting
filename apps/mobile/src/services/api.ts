// ======================================
// API Client Service
// ======================================
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { router } from 'expo-router';

// Dynamically detect the dev server IP from Expo's host URI
const devHost = Constants.expoConfig?.hostUri?.split(':')[0] || '192.168.100.19';

// NOTE: Set to true to test against Railway even in dev mode (no local server needed)
const USE_RAILWAY_IN_DEV = true;

const API_BASE = __DEV__ && !USE_RAILWAY_IN_DEV
  ? `http://${devHost}:3000`
  : 'https://meeting-intelligenceapi-production-ac00.up.railway.app';

let accessToken: string | null = null;

export async function loadToken() {
  accessToken = await SecureStore.getItemAsync('accessToken');
}

export async function saveTokens(access: string, refresh: string) {
  accessToken = access;
  await SecureStore.setItemAsync('accessToken', access);
  await SecureStore.setItemAsync('refreshToken', refresh);
}

export async function clearTokens() {
  accessToken = null;
  await SecureStore.deleteItemAsync('accessToken');
  await SecureStore.deleteItemAsync('refreshToken');
}

async function refreshAccessToken(): Promise<boolean> {
  try {
    const refreshToken = await SecureStore.getItemAsync('refreshToken');
    if (!refreshToken) return false;

    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });

    if (!res.ok) return false;

    const data = await res.json();
    await saveTokens(data.data.accessToken, data.data.refreshToken);
    return true;
  } catch {
    return false;
  }
}

export async function api<T = any>(
  path: string,
  options: RequestInit = {},
): Promise<{ success: boolean; data?: T; error?: string; [key: string]: any }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  let res = await fetch(`${API_BASE}${path}`, { ...options, headers });

  // Auto-refresh on 401
  if (res.status === 401 && accessToken) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      headers.Authorization = `Bearer ${accessToken}`;
      res = await fetch(`${API_BASE}${path}`, { ...options, headers });
    }
  }

  // Handle empty responses (e.g. 204 No Content from DELETE)
  if (res.status === 204 || res.headers.get('content-length') === '0') {
    return { success: true } as any;
  }

  let json: any;
  try {
    json = await res.json();
  } catch {
    // If the response body is empty or not valid JSON
    if (res.ok) return { success: true } as any;
    throw new Error(`Request failed with status ${res.status}`);
  }

  if (!res.ok) {
    if (res.status === 402) {
      router.push('/paywall');
      throw new Error('Payment Required');
    }
    throw new Error(json.error || `Request failed with status ${res.status}`);
  }

  return json;
}

export async function apiUpload<T = any>(
  path: string,
  formData: FormData,
): Promise<{ success: boolean; data?: T; error?: string }> {
  const headers: Record<string, string> = {};

  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers,
    body: formData,
  });

  const json = await res.json();

  if (!res.ok) {
    throw new Error(json.error || `Upload failed with status ${res.status}`);
  }

  return json;
}
