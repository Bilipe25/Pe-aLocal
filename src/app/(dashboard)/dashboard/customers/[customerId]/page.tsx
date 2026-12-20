import { ChevronRight, MessageCircle, Phone, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import {
  CUSTOMER_RELATIONSHIP_LABELS,
  isRelationshipAttentionSegment,
} from '@/domain/customers/relationship';
import { formatPhone, normalizePhone } from '@/lib/brazil';
import { formatCurrency } from '@/lib/utils';
import { CustomerAccountLink } from '@/features/customers/components/customer-account-link';
import { CustomerAnonymize } from '@/features/customers/components/customer-anonymize';
import {
  CustomerBlockControl,
  CustomerContactEditor,
  CustomerMergeTool,
  CustomerNotesEditor,
} from '@/features/customers/components/customer-staff-tools';
import { missYouMessage, missYouWhatsappHref } from '@/domain/customers/miss-you-message';
import { getStorefrontUrl } from '@/lib/storefront/urls';
import {
  ANONYMIZED_CUSTOMER_NAME,
  getCustomerProfileV1,
} from '@/server/services/customers-v1.service';
import { FeatureNotIncluded } from '@/components/dashboard/feature-not-included';
import { CustomersRestricted } from '@/features/customers/components/customers-restricted';
import { AuthorizationError } from '@/server/errors';
import { isActiveStoreCustomerListIncluded } from '@/server/services/store-feature-gate';

const legacyLabels = {
  NEW: 'Novo',
  RECURRING: 'Recorrente',
  LAPSED: 'Faz tempo que não pede',
} as const;

const orderStatusLabels: Record<string, string> = {
  PENDING: 'Recebido',
  AWAITING_PAYMENT: 'Aguardando pagamento',
  CONFIRMED: 'Confirmado',
  PREPARING: 'Em preparo',
  READY: 'Pronto',
  OUT_FOR_DELIVERY: 'Saiu para entrega',
  DELIVERED: 'Concluído',
  CANCELLED: 'Cancelado',
};

const addressLabels: Record<string, string> = { HOME: 'Casa', WORK: 'Trabalho', OTHER: 'Outro' };

function lastOrderCopy(days: number) {
  if (days === 0) return 'Hoje';
  if (days === 1) return 'Ontem';
  return `Há ${days} dias`;
}

export default async function CustomerProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ customerId: string }>;
  searchParams: Promise<{ pedidos?: string }>;
}) {
  if (!(await isActiveStoreCustomerListIncluded())) {
    return <FeatureNotIncluded feature="advancedReports" />;
  }
  const { customerId } = await params;
  const requestedOrders = Number.parseInt((await searchParams).pedidos ?? '', 10);
  let result;
  try {
    result = await getCustomerProfileV1(customerId, {
      orderLimit: Number.isFinite(requestedOrders) ? requestedOrders : undefined,
    });
  } catch (error) {
    if (error instanceof AuthorizationError) return <CustomersRestricted />;
    notFound();
  }
  const metrics = result.metrics;
  const dateFormat = new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'medium',
    timeZone: result.timeZone,
  });
  // Abre o pedido na Central já no dia dele (fuso da loja) e com a situação dele no quadro.
  const localDate = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: result.timeZone,
  });
  const orderHref = (order: { id: string; status: string; createdAt: Date }) =>
    `/dashboard/orders?${new URLSearchParams({
      date: localDate.format(order.createdAt),
      statuses: order.status,
      order: order.id,
    }).toString()}`;
  const phoneDigits = normalizePhone(result.customer.phone);
  const dialPhone = phoneDigits.startsWith('55') ? phoneDigits : `55${phoneDigits}`;
  const anonymized = result.customer.name === ANONYMIZED_CUSTOMER_NAME;
  const segment = result.relationship?.segment ?? metrics?.classification ?? null;
  const needsAttention =
    segment === 'COOLING' || segment === 'INACTIVE' || segment === 'LAPSED';
  const missYouHref = needsAttention
    ? missYouWhatsappHref(
        dialPhone,
        missYouMessage({
          customerName: result.customer.name,
          storeName: result.storeName,
          menuUrl: getStorefrontUrl(result.storeSlug),
        }),
      )
    : null;
  const usual = result.repurchase?.usual;
  const relationship = result.relationship;
  const description = relationship
    ? CUSTOMER_RELATIONSHIP_LABELS[relationship.segment]
    : metrics?.classification
      ? metrics.classification === 'LAPSED'
        ? legacyLabels.LAPSED
        : result.relationshipEnabled
          ? CUSTOMER_RELATIONSHIP_LABELS[metrics.classification]
          : legacyLabels[metrics.classification as keyof typeof legacyLabels]
      : 'Sem classificação de compras';

  return (
    <div>
      <PageHeader
        backHref="/dashboard/customers"
        title={result.customer.name}
        description={description}
      />

      {result.relationshipEnabled ? (
        <nav
          className="border-border mb-5 flex gap-1 overflow-x-auto border-b pb-2"
          aria-label="Seções do cliente"
        >
          {[
            ['#resumo', 'Resumo'],
            ['#relacionamento', 'Relacionamento'],
            ['#fidelidade', 'Fidelidade'],
            ['#pedidos', 'Pedidos'],
          ].map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="hover:bg-surface-secondary focus-visible:ring-brand-500 min-h-11 shrink-0 rounded-lg px-3 py-2.5 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none"
            >
              {label}
            </a>
          ))}
        </nav>
      ) : null}

      <dl
        id="resumo"
        className="border-border grid grid-cols-2 divide-x divide-y rounded-xl border sm:grid-cols-4 sm:divide-y-0"
      >
        <div className="p-4">
          <dt className="text-text-secondary text-xs">Pedidos concluídos</dt>
          <dd className="mt-1 font-mono text-xl font-bold">{metrics?.completedOrders ?? 0}</dd>
        </div>
        <div className="p-4">
          <dt className="text-text-secondary text-xs">Total em pedidos</dt>
          <dd className="mt-1 font-mono text-xl font-bold">
            {formatCurrency(metrics?.totalSpent ?? 0)}
          </dd>
        </div>
        <div className="p-4">
          <dt className="text-text-secondary text-xs">Pedido médio</dt>
          <dd className="mt-1 font-mono text-xl font-bold">
            {formatCurrency(metrics?.averageTicket ?? 0)}
          </dd>
        </div>
        <div className="p-4">
          <dt className="text-text-secondary text-xs">Último pedido</dt>
          <dd className="mt-1 text-sm font-bold">
            {relationship
              ? lastOrderCopy(relationship.lastOrderDaysAgo)
              : metrics?.lastOrderAt
                ? dateFormat.format(metrics.lastOrderAt)
                : '—'}
          </dd>
        </div>
      </dl>

      {relationship ? (
        <section
          id="relacionamento"
          className="border-border bg-surface mt-6 rounded-xl border p-4"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="font-bold">Relacionamento</h2>
              <p className="mt-2 text-lg font-semibold">
                {CUSTOMER_RELATIONSHIP_LABELS[relationship.segment]}
              </p>
              <p className="text-text-secondary mt-1 max-w-prose text-sm">
                {relationship.averageDaysBetweenOrders != null
                  ? `Costuma pedir a cada ${Math.max(1, Math.round(relationship.averageDaysBetweenOrders))} dias.`
                  : 'Ainda estamos conhecendo o ritmo de pedidos desta pessoa.'}{' '}
                {relationship.thresholds.mode === 'AUTOMATIC'
                  ? `A atenção começa depois de ${relationship.thresholds.coolingAfterDays} dias sem pedir.`
                  : 'Enquanto há pouco histórico, usamos a referência simples de 30 dias.'}
              </p>
            </div>
            {isRelationshipAttentionSegment(relationship.segment) && result.loyalty ? (
              <Button asChild className="shrink-0">
                <Link href="/dashboard/customers/return">
                  <RotateCcw aria-hidden="true" />
                  Trazer de volta
                </Link>
              </Button>
            ) : null}
          </div>
        </section>
      ) : result.relationshipEnabled ? (
        <section id="relacionamento" className="border-border mt-6 rounded-xl border p-4">
          <h2 className="font-bold">Relacionamento</h2>
          {metrics?.classification && metrics.classification !== 'LAPSED' ? (
            <>
              <p className="mt-2 text-lg font-semibold">
                {CUSTOMER_RELATIONSHIP_LABELS[metrics.classification]}
              </p>
              <p className="text-text-secondary mt-1 max-w-prose text-sm">
                {metrics.averageDaysBetweenOrders != null
                  ? `Costuma pedir a cada ${Math.max(1, Math.round(metrics.averageDaysBetweenOrders))} dias.`
                  : 'Ainda estamos conhecendo o ritmo de pedidos desta pessoa.'}
              </p>
            </>
          ) : (
            <p className="text-text-secondary mt-2 text-sm">
              A classificação aparece depois do primeiro pedido entregue e pago.
            </p>
          )}
        </section>
      ) : null}

      {(result.mostOrdered || usual) && (
        <section className="border-border bg-surface mt-6 grid gap-5 rounded-xl border p-4 sm:grid-cols-2">
          {result.mostOrdered && (
            <div>
              <h2 className="text-text-secondary text-xs">Mais pedido</h2>
              <p className="mt-1 font-semibold">{result.mostOrdered.productName}</p>
              <p className="text-text-secondary text-sm">
                Em {result.mostOrdered.orderCount} compras
              </p>
            </div>
          )}
          {usual && (
            <div>
              <h2 className="text-text-secondary text-xs">Pedido de sempre</h2>
              <p className="mt-1 font-semibold">
                {usual.items.map((item) => `${item.quantity}× ${item.productName}`).join(' + ')}
              </p>
              <p className="text-text-secondary text-sm">Repetido {usual.occurrences} vezes</p>
            </div>
          )}
        </section>
      )}

      <section className="border-border bg-surface mt-6 rounded-xl border p-4">
        <h2 className="font-bold">Contato</h2>
        <p className="mt-2 text-sm">{formatPhone(result.customer.phone)}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {missYouHref && !anonymized ? (
            <Button asChild size="sm">
              <a
                href={missYouHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Mandar “Sentimos sua falta” para ${result.customer.name} no WhatsApp`}
              >
                <MessageCircle aria-hidden="true" /> Mandar “Sentimos sua falta”
              </a>
            </Button>
          ) : null}
          <Button asChild variant="outline" size="sm">
            <a
              href={`https://wa.me/${dialPhone}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Chamar ${result.customer.name} no WhatsApp`}
            >
              <MessageCircle aria-hidden="true" /> Chamar no WhatsApp
            </a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={`tel:+${dialPhone}`} aria-label={`Ligar para ${result.customer.name}`}>
              <Phone aria-hidden="true" /> Ligar
            </a>
          </Button>
        </div>
        {!anonymized ? (
          <div className="mt-2">
            <CustomerContactEditor
              customerId={result.customer.id}
              name={result.customer.name}
              phone={result.customer.phone}
            />
          </div>
        ) : null}
      </section>

      {result.profilesReady && !anonymized ? (
        <section className="border-border bg-surface mt-6 rounded-xl border p-4">
          <h2 className="font-bold">Anotações da equipe</h2>
          <CustomerNotesEditor
            customerId={result.customer.id}
            note={result.staffProfile?.note ?? null}
            tags={result.staffProfile?.tags ?? []}
          />
        </section>
      ) : null}

      <section className="border-border bg-surface mt-6 rounded-xl border p-4">
        <h2 className="font-bold">Endereços salvos</h2>
        {result.addresses.length ? (
          <ul className="mt-2 grid gap-3">
            {result.addresses.map((address) => (
              <li key={address.id} className="text-sm">
                <p className="font-semibold">
                  {addressLabels[address.label] ?? 'Endereço'}
                  {address.isDefault ? (
                    <span className="text-text-secondary font-normal"> · principal</span>
                  ) : null}
                </p>
                <p className="text-text-secondary">
                  {address.street}, {address.number}
                  {address.complement ? ` · ${address.complement}` : ''} · {address.neighborhood},{' '}
                  {address.city}
                </p>
                {address.reference ? (
                  <p className="text-text-secondary">Referência: {address.reference}</p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-text-secondary mt-2 text-sm">Nenhum endereço salvo.</p>
        )}
      </section>

      <section className="border-border bg-surface mt-6 rounded-xl border p-4">
        <h2 className="font-bold">Conta do cliente</h2>
        <CustomerAccountLink
          customerId={result.customer.id}
          linkedAt={
            result.customer.consumerIdentityId && result.customer.consumerIdentityLinkedAt
              ? result.customer.consumerIdentityLinkedAt.toISOString()
              : null
          }
          proof={result.customer.consumerIdentityLinkProof}
        />
      </section>

      {result.loyalty ? (
        <section id="fidelidade" className="border-border bg-surface mt-6 rounded-xl border p-4">
          <h2 className="font-bold">Fidelidade e benefícios</h2>
          <p className="mt-2 font-mono text-xl font-bold">
            {result.loyalty.cycle
              ? `${result.loyalty.cycle.progress}/${result.loyalty.cycle.requiredOrders}`
              : 'Pronto para começar'}
          </p>
          <div className="text-text-secondary mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <span>
              {result.loyalty.availableRewards === 1
                ? '1 benefício disponível'
                : `${result.loyalty.availableRewards} benefícios disponíveis`}
            </span>
            <span>
              {result.loyalty.usedRewards === 1
                ? '1 benefício usado'
                : `${result.loyalty.usedRewards} benefícios usados`}
            </span>
          </div>
        </section>
      ) : null}

      <section id="pedidos" className="mt-7">
        <h2 className="font-bold">Últimos pedidos</h2>
        {result.orders.length ? (
          <ul className="border-border bg-surface mt-3 divide-y rounded-xl border">
            {result.orders.map((order) => (
              <li key={order.id}>
                <Link
                  href={orderHref(order)}
                  className="hover:bg-surface-secondary focus-visible:ring-brand-500 flex items-center justify-between gap-3 p-4 focus-visible:ring-2 focus-visible:outline-none"
                  aria-label={`Abrir pedido #${order.orderNumber} na Central`}
                >
                  <div>
                    <strong className="font-mono text-sm">Pedido #{order.orderNumber}</strong>
                    <p className="text-text-secondary mt-0.5 text-xs">
                      {dateFormat.format(order.createdAt)} ·{' '}
                      {orderStatusLabels[order.status] ?? order.status}
                    </p>
                  </div>
                  <span className="flex items-center gap-1">
                    <strong className="font-mono text-sm">{formatCurrency(order.total)}</strong>
                    <ChevronRight className="text-text-muted h-4 w-4" aria-hidden="true" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-text-secondary mt-2 text-sm">Nenhum pedido nesta loja.</p>
        )}
        {result.hasMoreOrders ? (
          <Link
            href={`/dashboard/customers/${result.customer.id}?pedidos=${result.orderLimit + 10}#pedidos`}
            scroll={false}
            className="text-brand-700 mt-3 inline-block min-h-11 py-3 text-sm font-semibold underline underline-offset-4"
          >
            Ver mais pedidos
          </Link>
        ) : null}
      </section>

      {!anonymized ? (
        <section className="border-border mt-7 grid gap-6 rounded-xl border p-4">
          <div>
            <h2 className="font-bold">Fichas duplicadas</h2>
            <p className="text-text-secondary mt-1 text-sm">
              A mesma pessoa pediu com outro telefone ou outro nome? Junte as fichas para ver todo
              o histórico num lugar só.
            </p>
            <CustomerMergeTool customerId={result.customer.id} customerName={result.customer.name} />
          </div>
          {result.profilesReady ? (
            <div>
              <h2 className="font-bold">Bloqueio</h2>
              <CustomerBlockControl
                customerId={result.customer.id}
                blockedAt={result.staffProfile?.blockedAt ?? null}
                blockedReason={result.staffProfile?.blockedReason ?? null}
              />
            </div>
          ) : null}
          <div>
            <h2 className="font-bold">Privacidade</h2>
            <CustomerAnonymize customerId={result.customer.id} />
          </div>
        </section>
      ) : null}
    </div>
  );
}
