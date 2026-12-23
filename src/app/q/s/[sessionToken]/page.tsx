import { CircleCheckBig, Utensils } from 'lucide-react';

import { DiningPublicBill } from '@/components/storefront/dining-public-bill';
import { DiningSessionActions } from '@/components/storefront/dining-session-actions';
import { DineInUnavailable } from '@/components/storefront/dine-in-unavailable';
import { StorefrontThemeShell } from '@/components/storefront/storefront-theme-shell';
import { getPublicStoreShellBySlug } from '@/server/queries/public-store';
import { getPublicDiningSession } from '@/server/services/dining-table-session.service';
import { isStorefrontNewLookEnabled } from '@/server/storefront-new-look';

export const dynamic = 'force-dynamic';

/** Esta página nunca usou o tema da loja: ele só entra junto com o visual novo. */
async function SessionTheme({
  storeSlug,
  children,
}: {
  storeSlug?: string;
  children: React.ReactNode;
}) {
  const store =
    storeSlug && isStorefrontNewLookEnabled(storeSlug)
      ? await getPublicStoreShellBySlug(storeSlug)
      : null;
  if (!store) return children;
  return (
    <StorefrontThemeShell
      storeSlug={store.slug}
      config={store.customization.config}
      className="min-h-screen"
      data-dine-in-context="true"
    >
      {children}
    </StorefrontThemeShell>
  );
}

export default async function PublicDiningSessionPage({
  params,
}: {
  params: Promise<{ sessionToken: string }>;
}) {
  const { sessionToken } = await params;
  const session = await getPublicDiningSession(sessionToken);
  if (session.state === 'INVALID') return <DineInUnavailable state="INVALID" />;
  if (session.state === 'CLOSED') {
    return (
      <SessionTheme storeSlug={session.storeSlug}>
        <main className="dining-session-public dining-session-public-closed">
          <CircleCheckBig aria-hidden="true" />
          <p className="dine-in-table-chip">
            <Utensils aria-hidden="true" /> {session.tableLabel}
          </p>
          <h1>Atendimento encerrado</h1>
          <p>Obrigado pela visita. Para iniciar um novo pedido, escaneie o QR Code da mesa.</p>
        </main>
      </SessionTheme>
    );
  }

  return (
    <SessionTheme storeSlug={session.storeSlug}>
      <main className="dining-session-public">
        <p className="dine-in-table-chip">
          <Utensils aria-hidden="true" /> Você está na {session.tableLabel}
        </p>
        <p className="dining-session-store-name">{session.storeName}</p>
        <h1>Seu atendimento continua aqui</h1>
        <p>Peça mais alguma coisa ou avise a equipe quando precisar.</p>
        {session.bill ? <DiningPublicBill bill={session.bill} /> : null}
        <DiningSessionActions
          sessionToken={sessionToken}
          continueOrderingHref={session.continueOrderingHref!}
          assistanceRequested={session.assistanceRequested}
          billRequested={session.billRequested}
          publicOperationsEnabled={session.publicOperationsEnabled}
        />
      </main>
    </SessionTheme>
  );
}
