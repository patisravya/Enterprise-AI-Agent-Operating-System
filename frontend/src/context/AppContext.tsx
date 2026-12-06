import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiFetch,
  getStoredOrgId,
  getStoredRefreshToken,
  getStoredToken,
  setStoredOrgId,
  setStoredRefreshToken,
  setStoredToken,
  tryRefreshAccessToken,
} from '../lib/api';

export interface Organization {
  id: string;
  name: string;
  slug: string;
  plan: string;
  environment: string;
  role_name?: string;
}

export interface User {
  id: string;
  email: string;
  full_name: string;
  avatar_initials: string;
  organizations: Organization[];
}

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: 'success' | 'error' | 'warning' | 'info';
}

interface AppContextValue {
  user: User | null;
  activeOrg: Organization | null;
  environment: 'production' | 'staging' | 'development';
  setEnvironment: (env: 'production' | 'staging' | 'development') => void;
  setActiveOrg: (org: Organization) => void;
  loadingAuth: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (fullName: string, email: string, password: string, orgName?: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  toasts: ToastItem[];
  pushToast: (title: string, variant?: ToastItem['variant'], description?: string) => void;
  dismissToast: (id: string) => void;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [activeOrg, setActiveOrgState] = useState<Organization | null>(null);
  const [environment, setEnvironment] = useState<'production' | 'staging' | 'development'>('production');
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [commandOpen, setCommandOpen] = useState(false);

  const pushToast = useCallback(
    (title: string, variant: ToastItem['variant'] = 'info', description?: string) => {
      const id = Math.random().toString(36).slice(2, 9);
      setToasts((prev) => [...prev, { id, title, description, variant }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const syncUserOrg = useCallback((u: User) => {
    setUser(u);
    const storedOrgId = getStoredOrgId();
    const matched = u.organizations.find((o) => o.id === storedOrgId) || u.organizations[0] || null;
    setActiveOrgState(matched);
    if (matched) setStoredOrgId(matched.id);
  }, []);

  const refreshUser = useCallback(async () => {
    let token = getStoredToken();
    if (!token && getStoredRefreshToken()) {
      const ok = await tryRefreshAccessToken();
      if (ok) token = getStoredToken();
    }
    if (!token) {
      setLoadingAuth(false);
      return;
    }
    try {
      const u = await apiFetch<User>('/auth/me');
      syncUserOrg(u);
    } catch {
      setStoredToken(null);
      setStoredRefreshToken(null);
      setUser(null);
    } finally {
      setLoadingAuth(false);
    }
  }, [syncUserOrg]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    const onExpired = () => {
      setUser(null);
      setActiveOrgState(null);
      pushToast('Session expired. Please sign in again.', 'warning');
    };
    window.addEventListener('contextos:session-expired', onExpired);
    return () => window.removeEventListener('contextos:session-expired', onExpired);
  }, [pushToast]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const login = async (email: string, password: string) => {
    const res = await apiFetch<{ access_token: string; refresh_token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(res.access_token);
    if (res.refresh_token) setStoredRefreshToken(res.refresh_token);
    syncUserOrg(res.user);
    pushToast(`Signed in as ${res.user.full_name}`, 'success');
  };

  const register = async (fullName: string, email: string, password: string, orgName?: string) => {
    const res = await apiFetch<{ access_token: string; refresh_token: string; user: User }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        full_name: fullName,
        email,
        password,
        organization_name: orgName || undefined,
      }),
    });
    setStoredToken(res.access_token);
    if (res.refresh_token) setStoredRefreshToken(res.refresh_token);
    syncUserOrg(res.user);
    pushToast('Organization workspace created', 'success');
  };

  const logout = async () => {
    const rt = getStoredRefreshToken();
    try {
      if (getStoredToken()) {
        await apiFetch('/auth/logout', {
          method: 'POST',
          body: JSON.stringify({ refresh_token: rt }),
        });
      }
    } catch {
      // ignore if token already expired
    }
    setStoredToken(null);
    setStoredRefreshToken(null);
    setStoredOrgId(null);
    setUser(null);
    setActiveOrgState(null);
  };

  const setActiveOrg = (org: Organization) => {
    setActiveOrgState(org);
    setStoredOrgId(org.id);
    pushToast(`Switched workspace to ${org.name}`, 'info');
  };

  return (
    <AppContext.Provider
      value={{
        user,
        activeOrg,
        environment,
        setEnvironment,
        setActiveOrg,
        loadingAuth,
        login,
        register,
        logout,
        refreshUser,
        toasts,
        pushToast,
        dismissToast,
        commandOpen,
        setCommandOpen,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
