'use client';

import type { ComponentProps } from 'react';

import { clearPosDevice } from '@/features/pos/pos-device-store';

/** Sair da conta, sem deixar pedido nem dado de cliente do PDV neste aparelho. */
export function LogoutForm(props: Omit<ComponentProps<'form'>, 'action' | 'method' | 'onSubmit'>) {
  return <form {...props} action="/api/auth/logout" method="POST" onSubmit={clearPosDevice} />;
}
