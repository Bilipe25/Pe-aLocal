'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

interface DashboardOperationsRegistration {
  recentOrderCount: number;
  soundEnabled: boolean;
  soundActivating: boolean;
  onToggleSound: (() => void) | null;
  onOpenLatestOrder: (() => void) | null;
}

interface DashboardOperationsContextValue extends DashboardOperationsRegistration {
  search: string;
  setSearch: (value: string) => void;
  register: (registration: DashboardOperationsRegistration) => void;
  reset: () => void;
}

const EMPTY_REGISTRATION: DashboardOperationsRegistration = {
  recentOrderCount: 0,
  soundEnabled: false,
  soundActivating: false,
  onToggleSound: null,
  onOpenLatestOrder: null,
};

const DEFAULT_CONTEXT: DashboardOperationsContextValue = {
  ...EMPTY_REGISTRATION,
  search: '',
  setSearch: () => undefined,
  register: () => undefined,
  reset: () => undefined,
};

const DashboardOperationsContext = createContext<DashboardOperationsContextValue>(DEFAULT_CONTEXT);

export function DashboardOperationsProvider({ children }: { children: ReactNode }) {
  const [search, setSearch] = useState('');
  const [registration, setRegistration] = useState(EMPTY_REGISTRATION);

  const register = useCallback((next: DashboardOperationsRegistration) => {
    setRegistration(next);
  }, []);

  const reset = useCallback(() => {
    setSearch('');
    setRegistration(EMPTY_REGISTRATION);
  }, []);

  const value = useMemo(
    () => ({ search, setSearch, register, reset, ...registration }),
    [register, registration, reset, search],
  );

  return (
    <DashboardOperationsContext.Provider value={value}>
      {children}
    </DashboardOperationsContext.Provider>
  );
}

export function useDashboardOperations() {
  return useContext(DashboardOperationsContext);
}
