import Link from 'next/link';
import {
  BadgeCheck,
  ArrowRight,
  Clock,
  CreditCard,
  Eye,
  ListChecks,
  MapPin,
  Palette,
  QrCode,
  Route,
  Settings,
  Store,
  Truck,
} from 'lucide-react';

import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { ReadOnlyNotice } from '@/components/shared/read-only-notice';
import { StoreStatusControl } from '@/features/stores/components/store-status-control';
import { StoreReadinessChecklist } from '@/features/stores/components/store-readiness-checklist';
import { StoreShareCard } from '@/features/stores/components/store-share-card';
import { loadStorePageData } from '@/features/stores/page-access';
import { buildSetupSteps, setupAssistantHref } from '@/features/stores/setup-steps';
import { getStorefrontUrl } from '@/lib/storefront/urls';
import { getStoreOverview } from '@/server/services/store-settings.service';

export const metadata = { title: 'Minha loja' };

const STATUS_MAP = {
  OPEN: { label: 'Aberta', variant: 'success' as const },
  CLOSED: { label: 'Fechada', variant: 'destructive' as const },
  PAUSED: { label: 'Pausada', variant: 'warning' as const },
};

const EFFECTIVE_STATUS_MAP = {
  OPEN: { label: 'Aceitando pedidos', variant: 'success' as const },
  CLOSED_BY_SCHEDULE: { label: 'Fechada pelo horário', variant: 'secondary' as const },
  MANUALLY_CLOSED: { label: 'Fechada manualmente', variant: 'destructive' as const },
  PAUSED: { label: 'Pedidos pausados', variant: 'warning' as const },
  TENANT_SUSPENDED: { label: 'Indisponível', variant: 'destructive' as const },
  BILLING_LOCKED: { label: 'Mensalidade vencida', variant: 'destructive' as const },
  STORE_INACTIVE: { label: 'Unidade inativa', variant: 'destructive' as const },
  NOT_READY: { label: 'Configuração incompleta', variant: 'warning' as const },
};

export default async function StorePage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const { store, readiness, availability, capabilities } = await loadStorePageData(() =>
    getStoreOverview(storeId),
  );
  const status = STATUS_MAP[store.status];
  const effectiveStatus = EFFECTIVE_STATUS_MAP[availability.state];
  const basePath = `/dashboard/stores/${store.id}`;

  const setup = buildSetupSteps({
    storeId: store.id,
    issueCodes: readiness.issues.map((issue) => issue.code),
    blockerCodes: readiness.blockers.map((issue) => issue.code),
    isReady: readiness.isReady,
    storeOpen: store.status === 'OPEN',
  });

  // Toda a configuração da unidade num lugar só, agrupada pelo que o lojista quer fazer.
  const sections = [
    {
      title: 'Essencial',
      links: [
        {
          title: 'Informações gerais',
          description: 'Nome, endereço do cardápio, descrição e contatos',
          href: `${basePath}/general`,
          icon: Settings,
          visible: capabilities.viewGeneral,
        },
        {
          title: 'Endereço',
          description: 'Onde fica a loja, para retirada e entrega',
          href: `${basePath}/address`,
          icon: MapPin,
          visible: capabilities.viewAddress,
        },
        {
          title: 'Horários de funcionamento',
          description: 'Dias e horários em que a loja aceita pedidos',
          href: `${basePath}/hours`,
          icon: Clock,
          visible: capabilities.viewHours,
        },
      ],
    },
    {
      title: 'Vendas',
      links: [
        {
          title: 'Entrega, retirada e regras',
          description: 'Pedido mínimo, prazo, formas de pagamento e agendamento',
          href: `${basePath}/operations`,
          icon: Truck,
          visible: capabilities.viewOperations,
        },
        {
          title: 'Área de entrega',
          description: 'Faixas de CEP atendidas e taxa de cada uma',
          href: '/dashboard/delivery',
          icon: Route,
          visible: capabilities.viewOperations,
        },
        {
          title: 'Pagamentos',
          description: 'Chave Pix e pagamento online',
          href: `${basePath}/payments`,
          icon: CreditCard,
          visible: capabilities.viewPayments,
        },
        {
          title: 'Mesas e QR Code',
          description: 'Crie, imprima e controle os QR Codes do salão',
          href: `${basePath}/tables`,
          icon: QrCode,
          visible: capabilities.viewDiningTables,
        },
      ],
    },
    {
      title: 'Cardápio online',
      links: [
        {
          title: 'Aparência',
          description: 'Logo, capa, cores, fontes e banners',
          href: `${basePath}/appearance`,
          icon: Palette,
          visible: capabilities.editDisplay,
        },
        {
          title: 'Exibição no cardápio',
          description: 'Informações da capa e do painel Sobre a loja',
          href: `${basePath}/display`,
          icon: Eye,
          visible: capabilities.viewDisplay,
        },
      ],
    },
    {
      title: 'Conta',
      links: [
        {
          title: 'Plano e recursos',
          description: 'O que está incluído no plano da loja',
          href: '/dashboard/plan',
          icon: BadgeCheck,
          visible: true,
        },
      ],
    },
  ]
    .map((section) => ({ ...section, links: section.links.filter((link) => link.visible) }))
    .filter((section) => section.links.length > 0);

  return (
    <div>
      <PageHeader
        title="Minha loja"
        description="Controle o funcionamento e as configurações da unidade selecionada."
        backHref="/dashboard/stores"
      />

      <div className="border-border bg-surface mb-6 rounded-xl border p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <Store className="text-brand-600 h-5 w-5" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-text-primary truncate font-semibold">{store.name}</p>
            <p className="text-text-secondary truncate text-sm">/{store.slug}</p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Badge variant={status.variant}>Configurada: {status.label}</Badge>
            <Badge variant={effectiveStatus.variant}>{effectiveStatus.label}</Badge>
          </div>
        </div>
        <p className="text-text-secondary mt-3 text-sm">
          {store.status === 'OPEN' && 'Funcionamento automático habilitado. '}
          {availability.reason}
        </p>
        <div className="border-border mt-4 border-t pt-4">
          {capabilities.changeStatus ? (
            <StoreStatusControl
              storeId={store.id}
              status={store.status}
              expectedConfigurationVersion={store.configurationVersion}
              share={{ storeName: store.name, storeUrl: getStorefrontUrl(store.slug) }}
            />
          ) : (
            <ReadOnlyNotice message="O status da unidade pode ser consultado acima, mas somente o proprietário pode alterá-lo." />
          )}
        </div>
      </div>

      {setup.next ? (
        <Link
          href={setupAssistantHref(store.id)}
          className="border-brand-200 bg-brand-50 hover:bg-brand-100 mb-6 flex min-h-20 items-center gap-3 rounded-xl border p-4 transition-colors sm:px-5"
        >
          <span className="bg-brand-600 rounded-lg p-2 text-white">
            <ListChecks className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="text-brand-800 font-semibold">
              Configuração guiada · {setup.completed} de {setup.total}
            </span>
            <span className="text-brand-800/80 mt-0.5 block text-sm">
              Próximo passo: {setup.next.title}
            </span>
          </span>
          <ArrowRight className="text-brand-700 shrink-0" aria-hidden="true" />
        </Link>
      ) : null}

      <StoreShareCard
        className="mb-6"
        storeName={store.name}
        storeUrl={getStorefrontUrl(store.slug)}
      />

      <StoreReadinessChecklist readiness={readiness} showActions={capabilities.changeStatus} />

      <div className="space-y-6">
        {sections.map((section) => (
          <section key={section.title} aria-labelledby={`store-section-${section.title}`}>
            <h2
              id={`store-section-${section.title}`}
              className="text-text-secondary mb-2 px-1 text-xs font-semibold tracking-wide uppercase"
            >
              {section.title}
            </h2>
            <nav
              className="divide-border border-border bg-surface divide-y overflow-hidden rounded-xl border"
              aria-label={section.title}
            >
              {section.links.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="hover:bg-surface-secondary flex min-h-20 items-center gap-3 p-4 transition-colors sm:px-5"
                >
                  <span className="bg-brand-50 text-brand-700 rounded-lg p-2">
                    <item.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="text-text-primary font-semibold">{item.title}</span>
                    <span className="text-text-secondary mt-0.5 block text-sm">
                      {item.description}
                    </span>
                  </span>
                  <ArrowRight className="text-text-muted shrink-0" aria-hidden="true" />
                </Link>
              ))}
            </nav>
          </section>
        ))}
      </div>
    </div>
  );
}
