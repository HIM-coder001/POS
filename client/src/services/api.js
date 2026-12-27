import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api',
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
});

// Attach JWT token to every request
api.interceptors.request.use((config) => {
  const user = JSON.parse(localStorage.getItem('retailedge_user') || 'null');
  if (user?.token) config.headers.Authorization = `Bearer ${user.token}`;
  return config;
});

// Handle 401 globally — redirect to login on expired/invalid token
api.interceptors.response.use(
  (res) => res,
  (error) => {
    const isLoginFlow = ['/auth/login', '/auth/verify-otp', '/auth/resend-otp']
      .some((path) => error.config?.url?.includes(path));
    if (error.response?.status === 401 && !isLoginFlow) {
      localStorage.removeItem('retailedge_user');
      // Only redirect if not already on the login page — prevents redirect loops
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export default api;
