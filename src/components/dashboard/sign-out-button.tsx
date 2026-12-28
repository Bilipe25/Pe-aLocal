'use client';

import { clearCourierDevice } from '@/features/deliveries/device';
import { clearPosDevice } from '@/features/pos/pos-device-store';
import { LogOut } from 'lucide-react';
import { useRef, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

/** Sair com confirmação: num aparelho de trabalho, um toque sem querer custa o PIN de novo. */
export function SignOutButton({ trigger }: { trigger?: ReactNode }) {
  const formRef = useRef<HTMLFormElement>(null);
  return (
    <>
      <form ref={formRef} action="/api/auth/logout" method="POST" hidden />
      <ConfirmDialog
        title="Sair da conta?"
        description="Para voltar, você vai precisar entrar de novo."
        confirmLabel="Sair"
        pendingLabel="Saindo…"
        onConfirm={() => {
          clearCourierDevice();
          clearPosDevice();
          formRef.current?.submit();
          // Mantém o diálogo até a página de entrada abrir.
          return new Promise<boolean>(() => undefined);
        }}
        trigger={
          trigger ?? (
            <Button variant="ghost" className="text-text-secondary h-11 shrink-0">
              <LogOut aria-hidden="true" /> Sair
            </Button>
          )
        }
      />
    </>
  );
}
