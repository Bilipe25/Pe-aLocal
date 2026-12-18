'use client';

import { createContext, useContext, type ReactNode } from 'react';

/** O que a IA pode fazer na loja ativa (vem do layout do painel). */
export interface AiScopeValue {
  storeId: string;
  voice: boolean;
  photo: boolean;
  pdf: boolean;
  enabled: boolean;
  advanced: boolean;
}

const AiScope = createContext<AiScopeValue>({
  storeId: '',
  voice: false,
  photo: false,
  pdf: false,
  enabled: false,
  advanced: false,
});

/**
 * Provedor cliente do escopo da IA. O layout do painel é componente de
 * servidor: ele não pode usar `AiScope.Provider` direto (a referência de
 * cliente não tem `.Provider`), então passa o valor por este componente.
 */
export function AiScopeProvider({ value, children }: { value: AiScopeValue; children: ReactNode }) {
  return <AiScope.Provider value={value}>{children}</AiScope.Provider>;
}

export function useAiScope() {
  return useContext(AiScope);
}
