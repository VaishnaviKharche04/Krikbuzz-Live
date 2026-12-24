import axios from 'axios';

const RAW_API_URL = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
const RAW_WS_URL = (import.meta.env.VITE_WS_URL || '').trim().replace(/\/+$/, '');

export const API_BASE_URL = RAW_API_URL;
export const TOKEN_STORAGE_KEY = 'krikbuzz_auth_token';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_STORAGE_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

/**
 * Derive a WebSocket URL matching the exact backend contract:
 * /ws?matchId=<id>&since=<seq>
 */
export function buildWsUrl(matchId, since = 0) {
  let wsBase = RAW_WS_URL;
  if (!wsBase) {
    if (API_BASE_URL) {
      wsBase = API_BASE_URL.replace(/^http/i, 'ws');
    } else if (typeof window !== 'undefined') {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      wsBase = `${protocol}//${window.location.host}`;
    } else {
      wsBase = 'ws://localhost:5000';
    }
  }

  const params = new URLSearchParams({ matchId });
  if (Number.isInteger(since) && since >= 0) {
    params.set('since', String(since));
  }
  return `${wsBase}/ws?${params.toString()}`;
}

export function extractApiError(err, fallback = 'Something went wrong. Please try again.') {
  if (err?.response?.data?.error) {
    const reason = err.response.data.reason;
    return reason ? `${err.response.data.error} (${reason})` : err.response.data.error;
  }
  if (err?.message === 'Network Error') {
    return 'Unable to reach the server. Please check your connection.';
  }
  return fallback;
}

export default api;
