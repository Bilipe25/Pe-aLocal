'use client';

import { ArrowRight, MessageCircle, X } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { dismissStoreWhatsappInviteAction } from '@/features/store-whatsapp/actions';

/** Convite discreto na Visão geral. Some ao dispensar e depois da primeira ativação. */
export function StoreWhatsappInvite({ storeId }: { storeId: string }) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;

  async function dismiss() {
    setHidden(true);
    const result = await dismissStoreWhatsappInviteAction(storeId).catch(() => null);
    if (result?.success) return;
    setHidden(false);
    toast.error('Não foi possível dispensar agora. Tente de novo.');
  }

  return (
    <section
      aria-label="Convite para o WhatsApp da loja"
      className="overview-card flex items-center gap-1 pr-1.5 md:col-span-full"
    >
      <Link
        href={`/dashboard/stores/${storeId}/whatsapp`}
        className="hover:bg-surface-secondary focus-visible:ring-brand-600 flex min-h-14 min-w-0 flex-1 items-center gap-3 px-4 py-2.5 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
      >
        <MessageCircle className="text-text-secondary size-5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 text-sm leading-snug">
          <strong className="text-text-primary block">Respostas prontas no WhatsApp</strong>
          <span className="text-text-secondary">Leve o cliente direto para o seu cardápio.</span>
        </span>
        <ArrowRight className="text-text-muted size-[18px] shrink-0" aria-hidden="true" />
      </Link>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-11 shrink-0"
        aria-label="Dispensar convite"
        onClick={() => void dismiss()}
      >
        <X aria-hidden="true" />
      </Button>
    </section>
  );
}
