'use client';

import { createContext, useContext } from 'react';

/** Lugares do topo do painel onde o PDV põe os próprios botões, e a tela cheia. */
export interface PosChrome {
  /** Antes do sininho. */
  actions: HTMLElement | null;
  /** Depois do sininho. */
  tools: HTMLElement | null;
  fullScreen: boolean;
  setFullScreen: (value: boolean) => void;
}

export const PosChromeContext = createContext<PosChrome | null>(null);

export const usePosChrome = () => useContext(PosChromeContext);
