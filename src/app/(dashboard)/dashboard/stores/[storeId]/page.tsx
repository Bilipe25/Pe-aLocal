import { storePresentation } from '@/features/stores/status-presentation';
import Link from 'next/link';
import {
  BadgeCheck,
  ArrowRight,
  Clock,
  CreditCard,
  Eye,
  HandPlatter,
  ListChecks,
  MapPin,
  MessageCircle,
  Palette,
  Printer,
  QrCode,
  Route,
  Settings,
  Truck,
  Users,
} from 'lucide-react';

import { PageHeader } from '@/components/shared/page-header';
import { ReadOnlyNotice } from '@/components/shared/read-only-notice';
import { panelAvailabilityReason } from '@/features/stores/panel-hours';
import { MobileStoreStatus } from '@/components/dashboard/mobile-store-status';
import { StoreReadinessChecklist } from '@/features/stores/components/store-readiness-checklist';
import { StoreShareCard } from '@/features/stores/components/store-share-card';
import { loadStorePageData } from '@/features/stores/page-access';
import { buildSetupSteps, setupAssistantHref } from '@/features/stores/setup-steps';
import { getStorefrontUrl } from '@/lib/storefront/urls';
import { getStoreOverview } from '@/server/services/store-settings.service';

export const metadata = { title: 'Minha loja' };

const ACCOUNT_SECTION = 'Equipe e conta';

export default async function StorePage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const { store, readiness, availability, capabilities, schedulingEnabled, operations, summary } =
    await loadStorePageData(() => getStoreOverview(storeId));
  const storeUrl = getStorefrontUrl(store.slug);
  const effectiveStatus = storePresentation(availability.state, schedulingEnabled);
  const statusReason = panelAvailabilityReason(availability, store.timeZone);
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
      title: 'Atendimento e vendas',
      links: [
        {
          title: 'Horários e feriados',
          href: `${basePath}/hours`,
          icon: Clock,
          visible: capabilities.viewHours,
        },
        {
          title: 'Entrega e retirada',
          href: `${basePath}/operations`,
          icon: Truck,
          detail: operations.fulfillment,
          visible: capabilities.viewOperations,
        },
        {
          title: 'Áreas e taxas de entrega',
          href: '/dashboard/delivery',
          icon: Route,
          detail:
            summary.deliveryZoneCount === 1
              ? '1 região cadastrada'
              : summary.deliveryZoneCount + ' regiões cadastradas',
          visible: capabilities.viewOperations,
        },
        {
          title: 'Pagamentos',
          href: `${basePath}/payments`,
          icon: CreditCard,
          detail: operations.payments,
          visible: capabilities.viewPayments,
        },
        {
          title: 'Mesas e QR Codes',
          href: `${basePath}/tables`,
          icon: QrCode,
          detail:
            operations.activeTables === 1
              ? '1 mesa ativa'
              : operations.activeTables + ' mesas ativas',
          visible: capabilities.viewDiningTables,
        },
        {
          title: 'Atendimento nas mesas',
          href: `${basePath}/waiter`,
          icon: HandPlatter,
          visible: capabilities.viewPayments && capabilities.viewDiningTables,
        },
        {
          title: 'Impressão de comandas',
          href: `${basePath}/printing`,
          icon: Printer,
          visible: capabilities.managePrinting,
        },
      ],
    },
    {
      title: 'Dados da loja',
      links: [
        {
          title: 'Nome e contato',
          href: `${basePath}/general`,
          icon: Settings,
          visible: capabilities.viewGeneral,
        },
        {
          title: 'Endereço da loja',
          href: `${basePath}/address`,
          icon: MapPin,
          visible: capabilities.viewAddress,
        },
      ],
    },
    {
      title: 'Cardápio online',
      links: [
        {
          title: 'Aparência e banners',
          href: `${basePath}/appearance`,
          icon: Palette,
          detail: operations.hasDraft ? 'Rascunho pendente' : undefined,
          visible: capabilities.editDisplay,
        },
        {
          title: 'Dados exibidos no cardápio',
          href: `${basePath}/display`,
          icon: Eye,
          visible: capabilities.viewDisplay,
        },
        {
          title: 'WhatsApp da loja',
          href: `${basePath}/whatsapp`,
          icon: MessageCircle,
          detail: 'Respostas prontas com o seu cardápio',
          visible: capabilities.manageWhatsapp,
        },
      ],
    },
    {
      title: ACCOUNT_SECTION,
      links: [
        {
          title: 'Equipe',
          href: `${basePath}/team`,
          icon: Users,
          detail: operations.teamSize === 1 ? '1 pessoa' : operations.teamSize + ' pessoas',
          visible: capabilities.manageTeam,
        },
        {
          title: capabilities.viewBilling ? 'Plano e cobrança' : 'Plano e recursos',
          href: '/dashboard/plan',
          icon: BadgeCheck,
          visible: capabilities.viewPlan,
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
        actions={
          <a
            href={storeUrl}
            target="_blank"
            rel="noreferrer"
            className="text-brand-700 hidden min-h-11 items-center gap-2 font-semibold hover:underline xl:inline-flex"
          >
            Ver cardápio ↗
          </a>
        }
      />
      <section
        aria-label="Funcionamento da loja"
        className="bg-surface border-border mb-6 rounded-xl border px-4 sm:px-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 py-4 sm:py-5">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-semibold">
              <span aria-hidden="true" className={`size-3 rounded-full ${effectiveStatus.dot}`} />
              {effectiveStatus.label}
            </h2>
            <p className="text-text-secondary mt-1 text-sm">
              {availability.nextTransitionAt
                ? statusReason.replace(/^[^.]+\.\s*/, '')
                : statusReason}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 max-[370px]:w-full max-[370px]:[&>*]:w-full max-[370px]:[&>*]:justify-center">
            {capabilities.changeStatus ? (
              <MobileStoreStatus
                storeStatus={{
                  storeId: store.id,
                  status: store.status,
                  configurationVersion: store.configurationVersion,
                  state: availability.state,
                  reason: statusReason,
                  canChange: true,
                  canEditHours: capabilities.editHours,
                }}
                share={{ storeName: store.name, storeUrl }}
                trigger={
                  <button
                    type="button"
                    className="bg-brand-600 hover:bg-brand-700 min-h-11 rounded-lg px-4 text-sm font-semibold text-white"
                  >
                    Gerenciar funcionamento
                  </button>
                }
              />
            ) : (
              <ReadOnlyNotice message="Somente o proprietário pode alterar o status." />
            )}
            {capabilities.viewHours && (
              <Link
                className="text-brand-700 inline-flex min-h-11 items-center text-sm font-semibold hover:underline"
                href={basePath + '/hours'}
              >
                Ver horários
              </Link>
            )}
          </div>
        </div>
        <StoreShareCard variant="settings" storeName={store.name} storeUrl={storeUrl} />
      </section>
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

      {readiness.issues.length > 0 && (
        <StoreReadinessChecklist readiness={readiness} showActions={capabilities.changeStatus} />
      )}

      <div className="grid gap-5 lg:grid-cols-2 lg:gap-x-6">
        {sections.map((section, index) => (
          <section
            className={
              section.title === 'Atendimento e vendas' && sections.length > 1
                ? 'lg:row-span-3 lg:flex lg:flex-col'
                : undefined
            }
            key={section.title}
            aria-labelledby={`store-section-${index}`}
          >
            <h2
              id={`store-section-${index}`}
              className="text-text-secondary mb-2 px-1 text-xs font-semibold tracking-wide uppercase"
            >
              {section.title}
            </h2>
            <nav
              className="divide-border border-border bg-surface flex flex-1 flex-col divide-y overflow-hidden rounded-xl border"
              aria-label={section.title}
            >
              {section.links.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="hover:bg-surface-secondary flex min-h-14 flex-1 items-center gap-3 px-3 py-2.5 transition-colors sm:min-h-16 sm:px-4"
                >
                  <span className="bg-brand-50 text-brand-700 rounded-lg p-2">
                    <item.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="text-text-primary font-semibold">{item.title}</span>
                    {item.detail && (
                      <span className="text-text-secondary block text-sm">{item.detail}</span>
                    )}
                  </span>
                  <ArrowRight className="text-text-muted shrink-0" aria-hidden="true" />
                </Link>
              ))}
              {section.title === ACCOUNT_SECTION && !setup.next && (
                <Link
                  href={setupAssistantHref(store.id)}
                  className="hover:bg-surface-secondary flex min-h-14 items-center gap-3 px-3 py-2.5 font-semibold transition-colors sm:min-h-16 sm:px-4"
                >
                  <span className="bg-brand-50 text-brand-700 rounded-lg p-2">
                    <ListChecks className="size-5" aria-hidden="true" />
                  </span>
                  Revisar configuração da loja
                  <ArrowRight
                    className="text-text-muted ml-auto size-5 shrink-0"
                    aria-hidden="true"
                  />
                </Link>
              )}
            </nav>
          </section>
        ))}
      </div>
    </div>
  );
}
