import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CircleCheck,
  ExternalLink,
  Palette,
  Store,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import {
  EditTenantProfileForm,
  StoreActiveAction,
  TenantMemberActions,
} from '@/components/admin/tenant-management-actions';
import { TenantStatusAction } from '@/components/admin/tenant-status-action';
import { AddTenantMemberForm, CreateStoreForm } from '@/components/admin/tenant-provisioning-forms';
import { TenantStatusBadge } from '@/components/admin/tenant-status-badge';
import { buttonVariants } from '@/components/ui/button';
import { RecordStorePaymentAction } from '@/components/admin/store-subscription-panel';
import { resolveSubscriptionState, type SubscriptionState } from '@/domain/billing/subscription';
import { detectStorePlan, storePlanLabel } from '@/domain/entitlements/plans';
import type { EffectiveStoreAvailabilityState } from '@/features/stores/availability';
import { cn } from '@/lib/utils';
import { formatDocument } from '@/schemas/admin-provisioning';
import { getAdminTenantDetails } from '@/server/services/admin.service';

export const metadata = { title: 'Estabelecimento' };

function formatShortDate(date: Date) {
  return date.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

function describeSubscription(state: SubscriptionState) {
  switch (state.kind) {
    case 'UNMANAGED':
      return { text: 'Sem cobrança registrada', className: 'text-text-primary' };
    case 'TRIAL':
      return {
        text: `Teste até ${formatShortDate(state.endsAt)} (${state.daysLeft} ${state.daysLeft === 1 ? 'dia' : 'dias'})`,
        className: state.daysLeft <= 7 ? 'text-warning font-medium' : 'text-text-primary',
      };
    case 'ACTIVE':
      return { text: `Paga até ${formatShortDate(state.endsAt)}`, className: 'text-success' };
    case 'EXPIRED':
      return {
        text: state.endedAt ? `Vencida em ${formatShortDate(state.endedAt)}` : 'Vencida',
        className: 'text-error font-medium',
      };
  }
}

const AVAILABILITY_LABELS: Record<
  EffectiveStoreAvailabilityState,
  { label: string; className: string }
> = {
  OPEN: { label: 'Aberta agora', className: 'bg-success-light text-success' },
  CLOSED_BY_SCHEDULE: {
    label: 'Fechada pelo horário',
    className: 'bg-surface-secondary text-text-secondary',
  },
  MANUALLY_CLOSED: {
    label: 'Fechada pela equipe',
    className: 'bg-surface-secondary text-text-secondary',
  },
  PAUSED: { label: 'Pausada', className: 'bg-warning-light text-warning' },
  TENANT_SUSPENDED: { label: 'Estabelecimento suspenso', className: 'bg-error-light text-error' },
  BILLING_LOCKED: { label: 'Mensalidade vencida', className: 'bg-error-light text-error' },
  STORE_INACTIVE: { label: 'Loja desativada', className: 'bg-error-light text-error' },
  NOT_READY: { label: 'Configuração incompleta', className: 'bg-warning-light text-warning' },
};

function formatDate(value: Date) {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Fortaleza',
  }).format(value);
}

export default async function AdminTenantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await getAdminTenantDetails(id);
  if (!tenant) notFound();

  return (
    <div className="space-y-6">
      <Link
        href="/admin/tenants"
        className="text-text-secondary hover:text-brand-600 inline-flex min-h-11 items-center gap-1 text-sm"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Voltar para estabelecimentos
      </Link>

      <section className="border-border bg-surface flex flex-col justify-between gap-4 rounded-xl border p-6 shadow-sm sm:flex-row sm:items-center">
        <div className="min-w-0">
          <p className="text-text-muted max-w-full text-sm break-all">
            ID do estabelecimento: {tenant.id}
          </p>
          <h1 className="text-text-primary mt-1 text-2xl font-bold text-balance break-words">
            {tenant.name}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <TenantStatusBadge status={tenant.status} />
            <span className="text-text-secondary text-sm">
              {formatDocument(tenant.document) ?? 'CPF/CNPJ não informado'}
            </span>
            <span className="text-text-muted text-sm">
              Cadastrado em {formatDate(tenant.createdAt)}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-start gap-2 sm:justify-end">
          <EditTenantProfileForm
            tenantId={tenant.id}
            name={tenant.name}
            document={formatDocument(tenant.document)}
          />
          <TenantStatusAction
            tenantId={tenant.id}
            tenantName={tenant.name}
            status={tenant.status}
          />
        </div>
      </section>

      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="border-border bg-surface rounded-xl border shadow-sm">
          <div className="border-border flex items-center gap-2 border-b px-5 py-4">
            <Users className="text-brand-600 h-5 w-5" aria-hidden="true" />
            <h2 className="text-text-primary font-semibold">Acessos da equipe</h2>
          </div>
          <div className="border-border border-b px-5 py-3">
            <AddTenantMemberForm tenantId={tenant.id} />
          </div>
          <ul className="divide-border divide-y">
            {tenant.members.map((member) => (
              <li key={member.id} className={cn('px-5 py-4', !member.isActive && 'opacity-75')}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-text-primary font-medium break-words">{member.user.name}</p>
                    <p className="text-text-secondary text-sm break-all">{member.user.email}</p>
                  </div>
                  <span
                    className={cn(
                      'shrink-0 rounded-full px-2.5 py-1 text-xs font-medium',
                      member.isActive && member.user.isActive
                        ? 'bg-success-light text-success'
                        : 'bg-error-light text-error',
                    )}
                  >
                    {!member.user.isActive
                      ? 'Conta bloqueada'
                      : member.isActive
                        ? 'Acesso ativo'
                        : 'Acesso desativado'}
                  </span>
                </div>
                <TenantMemberActions
                  tenantId={tenant.id}
                  memberId={member.id}
                  memberName={member.user.name}
                  role={member.role}
                  isActive={member.isActive}
                />
              </li>
            ))}
            {tenant.members.length === 0 && (
              <li className="px-5 py-8 text-center">
                <p className="text-text-primary text-sm font-medium">Nenhum acesso cadastrado</p>
                <p className="text-text-secondary mt-1 text-xs">
                  A equipe deste estabelecimento ainda não possui vínculos.
                </p>
              </li>
            )}
          </ul>
        </section>

        <section className="border-border bg-surface rounded-xl border shadow-sm">
          <div className="border-border flex items-center gap-2 border-b px-5 py-4">
            <Store className="text-brand-600 h-5 w-5" aria-hidden="true" />
            <h2 className="text-text-primary font-semibold">Lojas</h2>
          </div>
          <div className="border-border border-b px-5 py-3">
            <CreateStoreForm tenantId={tenant.id} />
          </div>
          <ul className="divide-border divide-y">
            {tenant.stores.map((store) => (
              <li key={store.id} className="space-y-3 px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-text-primary font-medium break-words">{store.name}</p>
                    <p className="text-text-secondary text-sm break-all">/{store.slug}</p>
                  </div>
                  {store.health ? (
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2.5 py-1 text-xs font-medium',
                        AVAILABILITY_LABELS[store.health.availability.state].className,
                      )}
                    >
                      {AVAILABILITY_LABELS[store.health.availability.state].label}
                    </span>
                  ) : (
                    <span className="bg-surface-secondary text-text-secondary shrink-0 rounded-full px-2.5 py-1 text-xs">
                      Estado indisponível
                    </span>
                  )}
                </div>
                <dl className="text-text-secondary grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
                  <div>
                    <dt className="text-text-muted text-xs">Plano</dt>
                    <dd className="text-text-primary">{storePlanLabel(store.entitlement)}</dd>
                  </div>
                  <div>
                    <dt className="text-text-muted text-xs">Mensalidade</dt>
                    {(() => {
                      const info = describeSubscription(
                        resolveSubscriptionState(store.subscription ?? null),
                      );
                      return <dd className={info.className}>{info.text}</dd>;
                    })()}
                  </div>
                  <div>
                    <dt className="text-text-muted text-xs">
                      Pedidos em {tenant.recentOrderWindowDays} dias
                    </dt>
                    <dd className="text-text-primary">{store.activity.recentOrderCount}</dd>
                  </div>
                  <div>
                    <dt className="text-text-muted text-xs">Último pedido</dt>
                    <dd className="text-text-primary">
                      {store.activity.lastOrderAt
                        ? formatDate(store.activity.lastOrderAt)
                        : 'Nenhum ainda'}
                    </dd>
                  </div>
                </dl>
                {store.health && store.health.blockers.length > 0 ? (
                  <div className="border-warning/30 bg-warning-light text-warning rounded-lg border p-3 text-sm">
                    <p className="flex items-center gap-2 font-medium">
                      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Falta configurar para receber pedidos
                    </p>
                    <ul className="mt-1 list-disc pl-6">
                      {store.health.blockers.map((issue) => (
                        <li key={issue.code}>{issue.title}</li>
                      ))}
                    </ul>
                  </div>
                ) : store.health ? (
                  <p className="text-success flex items-center gap-2 text-sm">
                    <CircleCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Configuração pronta para receber pedidos
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/admin/tenants/${tenant.id}/stores/${store.id}/customization`}
                    className={buttonVariants({ variant: 'outline', size: 'sm' })}
                  >
                    <Palette aria-hidden="true" /> Personalização e plano
                  </Link>
                  <Link
                    href={`/${store.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className={buttonVariants({ variant: 'ghost', size: 'sm' })}
                  >
                    <ExternalLink aria-hidden="true" /> Abrir cardápio
                  </Link>
                  <RecordStorePaymentAction
                    tenantId={tenant.id}
                    storeId={store.id}
                    storeName={store.name}
                    currentPlanKey={
                      store.subscription?.planKey ??
                      (store.entitlement ? detectStorePlan(store.entitlement) : null)
                    }
                  />
                  <StoreActiveAction
                    tenantId={tenant.id}
                    storeId={store.id}
                    storeName={store.name}
                    isActive={store.isActive}
                  />
                </div>
              </li>
            ))}
            {tenant.stores.length === 0 && (
              <li className="text-text-muted px-5 py-8 text-center text-sm">
                Nenhuma loja ainda. Use “Adicionar loja” para criar a primeira.
              </li>
            )}
          </ul>
        </section>
      </div>

      <aside className="border-info/30 bg-info-light text-info flex items-start gap-3 rounded-xl border p-4 text-sm">
        <Building2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        Todas as ações desta página ficam registradas na auditoria. Nome, endereço e dados
        comerciais de cada loja são gerenciados pela equipe da loja em Configurações › Geral.
      </aside>
    </div>
  );
}
