import { createRoot } from 'react-dom/client';
import { CanonicalOfferForm } from '@/features/offers/components/canonical-offer-form';
import { OffersManager } from '@/features/offers/components/offers-manager';
import '@/app/globals.css';
import '@/app/panel.css';
const offer = {
  id: 'offer',
  version: 3,
  kind: 'FREE_DELIVERY' as const,
  name: 'Entrega grátis para aproveitar o fim de semana',
  description: 'Uma condição simples para o pedido da família.',
  isActive: true,
  modalities: ['DELIVERY'],
  fixedPrice: 0,
  productId: null,
  minSubtotal: 3000,
  maxApplicationsPerOrder: 1,
  maxTotalUses: 20,
  maxUsesPerCustomer: 2,
  startsOn: '2026-09-10',
  endsOnExclusive: '2026-09-12',
  weekdays: [],
  startMinute: null,
  endMinuteExclusive: null,
};
createRoot(document.getElementById('root')!).render(
  <main className="bg-surface text-text-primary mx-auto max-w-5xl space-y-8 p-4 sm:p-6">
    <header>
      <h1 className="text-2xl font-bold">Gestão de ofertas</h1>
      <p>Fixture isolada. Nenhuma alteração será enviada.</p>
    </header>
    <OffersManager
      offers={[
        {
          kind: 'CANONICAL',
          id: 'offer',
          version: 3,
          name: offer.name,
          isActive: true,
          archivedAt: null,
          activeNow: false,
          technicalKind: 'FREE_DELIVERY',
          legacyKind: null,
          typeLabel: 'Entrega grátis',
          benefitLabel: 'Entrega grátis a partir de R$ 30,00',
          schedule: offer,
          unavailableReason: 'Confirmação de acesso não habilitada nesta loja.',
        },
      ]}
      canEdit
      page={1}
      totalPages={2}
      total={26}
    />
    <CanonicalOfferForm products={[]} offer={offer} />
  </main>,
);
