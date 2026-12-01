import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const stored = localStorage.getItem('user');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState(() => localStorage.getItem('token'));
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    localStorage.removeItem('token');
    localStorage.removeItem('user');
  }, []);

  // Validate session on mount if token exists
  useEffect(() => {
    async function loadMe() {
      if (!token) {
        setLoading(false);
        return;
      }

      try {
        const res = await api.get('/auth/me');
        if (res.data?.user) {
          setUser(res.data.user);
          localStorage.setItem('user', JSON.stringify(res.data.user));
        }
      } catch (err) {
        console.warn('Session expired or invalid:', err.message);
        logout();
      } finally {
        setLoading(false);
      }
    }

    loadMe();

    // Listen to unauthorized events from api client
    const handleUnauthorized = () => logout();
    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized);
  }, [token, logout]);

  const applySession = useCallback((newToken, newUser) => {
    setToken(newToken);
    setUser(newUser);
    localStorage.setItem('token', newToken);
    localStorage.setItem('user', JSON.stringify(newUser));
  }, []);

  const login = async (email, password) => {
    const res = await api.post('/auth/login', { email, password });
    const { token: newToken, user: newUser } = res.data;

    applySession(newToken, newUser);
    return newUser;
  };

  const register = async ({ fullName, email, password, phone, timezone }) => {
    const res = await api.post('/auth/register', {
      fullName,
      email,
      password,
      phone: phone || null,
      timezone: timezone || 'Asia/Kathmandu',
    });

    if (res.data?.token && res.data?.user) {
      applySession(res.data.token, res.data.user);
    }

    return res.data;
  };

  const verifyEmail = useCallback(
    async (verificationToken) => {
      const res = await api.post('/auth/verify-email', { token: verificationToken });
      if (res.data?.token && res.data?.user) {
        applySession(res.data.token, res.data.user);
      }
      return res.data;
    },
    [applySession],
  );

  const resendVerification = useCallback(async (email) => {
    const res = await api.post('/auth/resend-verification', { email });
    return res.data;
  }, []);

  const refreshProfile = async () => {
    if (!token) return;
    try {
      const res = await api.get('/auth/me');
      if (res.data?.user) {
        setUser(res.data.user);
        localStorage.setItem('user', JSON.stringify(res.data.user));
      }
    } catch (err) {
      console.error('Failed to refresh profile:', err);
    }
  };

  const updateProfile = async ({ fullName, phone, timezone }) => {
    const res = await api.put('/auth/me', {
      fullName,
      phone: phone || null,
      timezone,
    });
    if (res.data?.user) {
      setUser(res.data.user);
      localStorage.setItem('user', JSON.stringify(res.data.user));
      return res.data.user;
    }
    return null;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        isAuthenticated: Boolean(user && token),
        isAdmin: user?.role === 'superadmin',
        login,
        register,
        verifyEmail,
        resendVerification,
        logout,
        refreshProfile,
        updateProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export default AuthContext;
