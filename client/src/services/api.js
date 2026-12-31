import axios from 'axios';

const baseURL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const api = axios.create({
  baseURL,
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
});

const NO_REFRESH_PATHS = [
  '/auth/login',
  '/auth/verify-otp',
  '/auth/resend-otp',
  '/auth/signup',
  '/auth/verify-signup',
  '/auth/refresh',
  '/auth/logout',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/verify-manager',
  '/auth/forget-device',
];

const PUBLIC_PATHS = ['/', '/login', '/register'];

let refreshPromise = null;

function readStoredUser() {
  try {
    return JSON.parse(localStorage.getItem('duka_user') || 'null');
  } catch {
    return null;
  }
}

function storeRefreshedUser(data) {
  const prev = readStoredUser();
  if (!prev && !data?.token) return;
  const next = { ...(prev || {}), ...data, token: data?.token || prev?.token };
  localStorage.setItem('duka_user', JSON.stringify(next));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('duka:user-updated', { detail: next }));
  }
  return next;
}

export function refreshAccessToken() {
  if (!refreshPromise) {
    refreshPromise = axios
      .post(`${baseURL}/auth/refresh`, {}, { withCredentials: true, headers: { 'Content-Type': 'application/json' } })
      .then(({ data }) => {
        if (!data?.token) throw new Error('Refresh response missing token');
        storeRefreshedUser(data);
        return data.token;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

function clearSessionAndRedirect() {
  localStorage.removeItem('duka_user');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('duka:user-updated', { detail: null }));
    if (!PUBLIC_PATHS.includes(window.location.pathname)) {
      window.location.href = '/login';
    }
  }
}

api.interceptors.request.use((config) => {
  const user = readStoredUser();
  if (user?.token) {
    config.headers = config.headers || {};
    if (!config.headers.Authorization) config.headers.Authorization = `Bearer ${user.token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const config = error.config;
    const url = config?.url || '';
    const isAuthFlow = NO_REFRESH_PATHS.some((path) => url.includes(path));

    if (error.response?.status === 401 && !isAuthFlow && config && !config._retry && !config.skipAuthRefresh) {
      config._retry = true;
      try {
        const token = await refreshAccessToken();
        config.headers = config.headers || {};
        config.headers.Authorization = `Bearer ${token}`;
        return api(config);
      } catch {
        clearSessionAndRedirect();
        return Promise.reject(error);
      }
    }

    return Promise.reject(error);
  }
);

export default api;
