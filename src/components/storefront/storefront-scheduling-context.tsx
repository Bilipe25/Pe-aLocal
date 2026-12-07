'use client';

import { createContext, useContext, type ReactNode } from 'react';

/**
 * Indica se a loja, mesmo fechada agora, aceita pedidos agendados.
 * O padrão `false` mantém o comportamento de "Loja fechada" onde não há provedor.
 */
const StorefrontSchedulingContext = createContext(false);

export function StorefrontSchedulingProvider({
  canSchedule,
  children,
}: {
  canSchedule: boolean;
  children: ReactNode;
}) {
  return (
    <StorefrontSchedulingContext.Provider value={canSchedule}>
      {children}
    </StorefrontSchedulingContext.Provider>
  );
}

export function useStorefrontCanSchedule() {
  return useContext(StorefrontSchedulingContext);
}
