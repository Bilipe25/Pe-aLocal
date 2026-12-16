'use client';
import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};
const client = () => true;
const server = () => false;

// Impede perder o primeiro toque entre a exibição do HTML e a ativação dos controles pelo React.
export function useInteractive() {
  return useSyncExternalStore(subscribe, client, server);
}
