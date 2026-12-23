'use client';

import { createContext, useContext, type ReactNode } from 'react';

import { storefrontCartHref } from '@/features/storefront/cart-window';

/**
 * Indica se a vitrine usa o visual novo e se a sacola abre como janela. O padrão
 * mantém o comportamento atual onde não há provedor (mesa, prévia do painel e lojas
 * com as chaves desligadas).
 */
const StorefrontLookContext = createContext({ newLook: false, cartWindow: false });

export function StorefrontLookProvider({
  newLook,
  cartWindow = false,
  children,
}: {
  newLook: boolean;
  cartWindow?: boolean;
  children: ReactNode;
}) {
  return (
    <StorefrontLookContext.Provider value={lookValue(newLook, newLook && cartWindow)}>
      {children}
    </StorefrontLookContext.Provider>
  );
}

const LOOKS = {
  current: { newLook: false, cartWindow: false },
  new: { newLook: true, cartWindow: false },
  newWithWindow: { newLook: true, cartWindow: true },
};

function lookValue(newLook: boolean, cartWindow: boolean) {
  if (cartWindow) return LOOKS.newWithWindow;
  return newLook ? LOOKS.new : LOOKS.current;
}

export function useStorefrontNewLook() {
  return useContext(StorefrontLookContext).newLook;
}

export function useStorefrontCartWindow() {
  return useContext(StorefrontLookContext).cartWindow;
}

/** Endereço da sacola desta loja, conforme a chave da janela. */
export function useStorefrontCartHref(storeSlug: string) {
  return storefrontCartHref(storeSlug, useStorefrontCartWindow());
}
