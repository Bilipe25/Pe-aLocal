import Image from 'next/image';
import type { ReactNode } from 'react';

import { SignOutButton } from '@/components/dashboard/sign-out-button';

/**
 * Painel de quem tem uma tela só (Cozinha, Garçom e Entregador): sem menu, busca nem
 * dados da loja. A cozinha e o garçom trazem a própria barra, então esta some.
 */
export function SingleScreenShell({
  userName,
  children,
}: {
  userName: string;
  children: ReactNode;
}) {
  return (
    <div className="kds-dashboard-shell single-screen-shell min-h-dvh">
      <header className="single-screen-header border-border bg-surface/95 sticky top-0 z-30 border-b backdrop-blur-md">
        <div className="mx-auto flex min-h-16 max-w-3xl items-center gap-3 px-4">
          <Image
            unoptimized
            src="/pwa/pedidolocal-icon-v1-192.png"
            alt="PedidoLocal"
            width={36}
            height={36}
            className="size-9 shrink-0 object-contain"
            priority
          />
          <p className="text-text-primary min-w-0 flex-1 truncate font-semibold">{userName}</p>
          <SignOutButton />
        </div>
      </header>
      {children}
    </div>
  );
}
