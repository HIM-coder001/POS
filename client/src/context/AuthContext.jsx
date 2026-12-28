/* eslint-disable react-refresh/only-export-components */

import { createContext, useContext, useState, useCallback, useEffect } from 'react';
import api from '../services/api';
import toast from 'react-hot-toast';

const AuthContext = createContext(null);

function readStoredUser() {
  try {
    return JSON.parse(localStorage.getItem('duka_user')) || null;
  } catch {
    return null;
  }
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => readStoredUser());

  useEffect(() => {
    const handleUserUpdated = (event) => {
      if (event.type === 'storage' && event.key !== 'duka_user') return;
      setUser(event.detail !== undefined ? event.detail : readStoredUser());
    };
    window.addEventListener('duka:user-updated', handleUserUpdated);
    window.addEventListener('storage', handleUserUpdated);
    return () => {
      window.removeEventListener('duka:user-updated', handleUserUpdated);
      window.removeEventListener('storage', handleUserUpdated);
    };
  }, []);

  const login = useCallback(async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    // Step 1 returns otpSent:true — caller handles OTP step
    return data;
  }, []);

  const completeLogin = useCallback((data) => {
    localStorage.setItem('duka_user', JSON.stringify(data));
    setUser(data);
    toast.success(`Welcome back, ${data.name || 'there'}!`);
    return data;
  }, []);

  const verifyOtp = useCallback(async (email, otp, rememberDevice = false) => {
    const { data } = await api.post('/auth/verify-otp', { email, otp, rememberDevice });
    return data;
  }, []);

  const resendOtp = useCallback(async (email) => {
    await api.post('/auth/resend-otp', { email });
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout', {}, { skipAuthRefresh: true });
    } catch {
      // Clear local session even if the server session already expired.
    }
    localStorage.removeItem('duka_user');
    setUser(null);
    toast.success('Logged out successfully');
  }, []);

  const updateUser = useCallback((updates) => {
    setUser((current) => {
      const next = { ...current, ...updates };
      localStorage.setItem('duka_user', JSON.stringify(next));
      return next;
    });
  }, []);

  return (
    <AuthContext.Provider value={{ user, login, completeLogin, verifyOtp, resendOtp, logout, updateUser, isAuthenticated: !!user }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be inside AuthProvider');
  return ctx;
};
