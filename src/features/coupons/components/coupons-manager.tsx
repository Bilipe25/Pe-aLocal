'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarClock, Eye, Link2, Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { EmptyState } from '@/components/shared/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AiPromoText } from '@/features/ai/components/ai-promo-text';
import {
  authorizeCouponBannerAction,
  deleteCouponAction,
  setCouponActiveAction,
} from '@/features/coupons/actions';
import {
  CouponForm,
  type CouponData,
  type CouponDraft,
} from '@/features/coupons/components/coupon-form';
import { formatCurrency } from '@/lib/utils';

function couponStatus(coupon: CouponData, now: number) {
  if (!coupon.isActive) return { label: 'Inativo', variant: 'secondary' as const };
  if (coupon.maxUsages !== null && coupon.usageCount >= coupon.maxUsages) {
    return { label: 'Esgotado', variant: 'warning' as const };
  }
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() <= now) {
    return { label: 'Expirado', variant: 'secondary' as const };
  }
  if (coupon.startsAt && new Date(coupon.startsAt).getTime() > now) {
    return { label: 'Agendado', variant: 'outline' as const };
  }
  return { label: 'Ativo', variant: 'success' as const };
}

function formatCouponValue(coupon: CouponData) {
  return coupon.type === 'PERCENTAGE' ? `${coupon.value}%` : formatCurrency(coupon.value);
}

/** Datas no horário da loja, o mesmo usado no formulário. */
function formatDate(value: string | null, timeZone: string) {
  if (!value) return null;
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(value));
}

const STATUS_FILTERS = [
  ['ALL', 'Todos'],
  ['ACTIVE', 'Ativos'],
  ['SCHEDULED', 'Agendados'],
  ['EXPIRED', 'Expirados'],
  ['SOLD_OUT', 'Esgotados'],
  ['INACTIVE', 'Inativos'],
] as const;

type CouponWithResults = CouponData & {
  isPublic?: boolean;
  results?: { orderCount: number; discount: number; revenue: number };
};

export function CouponsManager({
  coupons,
  canEdit,
  page,
  totalPages,
  total,
  referenceTime,
  timeZone,
  draft,
  aiEnabled = false,
  storeSlug,
  bannerStoreId,
  openNew = false,
  status: statusFilter = 'ALL',
  search = '',
}: {
  storeSlug: string;
  bannerStoreId?: string;
  openNew?: boolean;
  status?: string;
  search?: string;
  /** Mostra o "Divulgar com IA" nos cupons que estão valendo. */
  aiEnabled?: boolean;
  timeZone: string;
  /** Cupom sugerido pelo assistente (abre o formulário preenchido). */
  draft?: CouponDraft;
  coupons: CouponWithResults[];
  canEdit: boolean;
  page: number;
  totalPages: number;
  total: number;
  referenceTime: number;
}) {
  const router = useRouter();
  const [creating, setCreating] = useState(
    canEdit && ((total === 0 && statusFilter === 'ALL' && !search) || Boolean(draft) || openNew),
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  // Ativar/desativar muda na hora e volta atrás se o servidor recusar.
  const [optimisticActive, setOptimisticActive] = useState<Record<string, boolean>>({});
  const filtered = statusFilter !== 'ALL' || Boolean(search);

  function pageHref(nextPage: number) {
    const params = new URLSearchParams({ page: String(nextPage) });
    if (statusFilter !== 'ALL') params.set('status', statusFilter);
    if (search) params.set('busca', search);
    return `/dashboard/coupons?${params}`;
  }

  async function toggle(coupon: CouponData) {
    if (pendingId) return;
    const next = !coupon.isActive;
    setPendingId(coupon.id);
    setOptimisticActive((current) => ({ ...current, [coupon.id]: next }));
    try {
      const result = await setCouponActiveAction(coupon.id, next);
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      toast.success(
        next ? `Cupom “${coupon.code}” ativado.` : `Cupom “${coupon.code}” desativado.`,
      );
      router.refresh();
    } catch {
      toast.error('Não foi possível atualizar. Tente novamente.');
    } finally {
      setOptimisticActive((current) => {
        const rest = { ...current };
        delete rest[coupon.id];
        return rest;
      });
      setPendingId(null);
    }
  }

  async function copyLink(coupon: CouponData) {
    const url = `${window.location.origin}/${storeSlug}?coupon=${encodeURIComponent(coupon.code)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copiado. Quem abrir já entra com o cupom na sacola.');
    } catch {
      toast.error(`Não foi possível copiar. Link: ${url}`);
    }
  }

  async function remove(coupon: CouponData) {
    const result = await deleteCouponAction(coupon.id);
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    toast.success(`Cupom “${coupon.code}” excluído.`);
    router.refresh();
    return true;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-text-secondary text-sm">
          {filtered
            ? `${total} ${total === 1 ? 'cupom encontrado' : 'cupons encontrados'}.`
            : `${total} ${total === 1 ? 'cupom cadastrado' : 'cupons cadastrados'} nesta loja.`}
        </p>
        {canEdit && !creating && (
          <Button type="button" onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" /> Novo cupom
          </Button>
        )}
      </div>

      {!canEdit && (
        <div className="border-info/25 bg-info-light text-text-primary flex items-start gap-3 rounded-lg border p-3 text-sm">
          <Eye className="text-info mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Seu perfil pode consultar regras e resultados. Proprietários e gerentes podem criar,
            editar ou excluir cupons.
          </p>
        </div>
      )}

      {creating && (
        <section
          className="border-border bg-surface rounded-xl border p-4 sm:p-5"
          aria-labelledby="new-coupon-heading"
        >
          <div className="mb-5">
            <h2 id="new-coupon-heading" className="text-text-primary text-lg font-semibold">
              Criar cupom
            </h2>
            <p className="text-text-secondary mt-1 text-sm">
              As regras serão revalidadas pelo servidor no momento da compra.
            </p>
          </div>
          <CouponForm
            timeZone={timeZone}
            draft={draft}
            onCancel={
              total > 0 || draft || statusFilter !== 'ALL' || search
                ? () => setCreating(false)
                : undefined
            }
            onSaved={() => setCreating(false)}
          />
        </section>
      )}

      {(total > 0 || filtered) && (
        <form
          action="/dashboard/coupons"
          className="flex flex-wrap items-end gap-3"
          aria-label="Filtrar cupons"
        >
          <label className="space-y-1 text-sm">
            Buscar código
            <input
              name="busca"
              defaultValue={search}
              maxLength={32}
              autoCapitalize="characters"
              placeholder="Ex.: BEMVINDO"
              className="border-border bg-surface block min-h-11 rounded-lg border px-3 font-mono text-base uppercase"
            />
          </label>
          <label className="space-y-1 text-sm">
            Status
            <select
              name="status"
              defaultValue={statusFilter}
              className="border-border bg-surface block min-h-11 rounded-lg border px-3 text-base"
            >
              {STATUS_FILTERS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" variant="outline">
            Filtrar
          </Button>
          {filtered && (
            <Button asChild variant="ghost">
              <Link href="/dashboard/coupons">Limpar filtros</Link>
            </Button>
          )}
        </form>
      )}

      {coupons.length === 0 && !creating ? (
        filtered ? (
          <EmptyState
            illustration="ticket"
            title="Nenhum cupom encontrado"
            description="Mude a busca ou o status para ver outros cupons."
          />
        ) : (
          <EmptyState
            illustration="ticket"
            title="Nenhum cupom cadastrado"
            description={
              canEdit
                ? 'Crie uma condição promocional exclusiva para esta loja.'
                : 'Ainda não há condições promocionais para consultar.'
            }
          />
        )
      ) : (
        <div className="space-y-3">
          {coupons.map((serverCoupon) => {
            const coupon =
              serverCoupon.id in optimisticActive
                ? { ...serverCoupon, isActive: optimisticActive[serverCoupon.id] }
                : serverCoupon;
            const status = couponStatus(coupon, referenceTime);
            const start = formatDate(coupon.startsAt, timeZone);
            const end = formatDate(coupon.expiresAt, timeZone);
            return (
              <section key={coupon.id} className="border-border bg-surface rounded-xl border">
                <div className="flex flex-col gap-4 p-4 sm:p-5">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-text-primary font-mono text-lg font-bold">
                          {coupon.code}
                        </h2>
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </div>
                      <p className="text-text-primary mt-2 text-2xl font-bold">
                        {formatCouponValue(coupon)}
                        <span className="text-text-secondary ml-2 text-sm font-normal">
                          de desconto
                        </span>
                      </p>
                    </div>

                    {canEdit && (
                      <div className="flex flex-wrap gap-2">
                        {bannerStoreId && (
                          <ConfirmDialog
                            title={
                              coupon.isPublic
                                ? 'Retirar autorização?'
                                : 'Autorizar divulgação pública?'
                            }
                            description={
                              coupon.isPublic
                                ? 'O cupom deixará de aparecer em banners. Quem já tem o código ainda pode usá-lo conforme as regras do cupom.'
                                : 'O código ' +
                                  coupon.code +
                                  ' poderá aparecer para todos em Banners. Autorizar não cria um banner.'
                            }
                            confirmLabel={coupon.isPublic ? 'Retirar autorização' : 'Autorizar'}
                            trigger={
                              <Button type="button" variant="outline">
                                {coupon.isPublic ? 'Retirar de Banners' : 'Autorizar em Banners'}
                              </Button>
                            }
                            onConfirm={async () => {
                              const result = await authorizeCouponBannerAction(
                                bannerStoreId,
                                coupon.id,
                                !coupon.isPublic,
                                coupon.updatedAt,
                              );
                              if (!result.success) {
                                toast.error(result.error.message);
                                return false;
                              }
                              toast.success(
                                coupon.isPublic
                                  ? 'Autorização retirada.'
                                  : 'Cupom autorizado para Banners.',
                              );
                              router.refresh();
                            }}
                          />
                        )}
                        {aiEnabled && (status.label === 'Ativo' || status.label === 'Agendado') ? (
                          <AiPromoText
                            facts={{ kind: 'COUPON', title: coupon.code, id: coupon.id }}
                            key={coupon.updatedAt}
                          />
                        ) : null}
                        <Button type="button" variant="outline" onClick={() => copyLink(coupon)}>
                          <Link2 aria-hidden="true" /> Copiar link
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={pendingId !== null}
                          onClick={() => toggle(coupon)}
                        >
                          {coupon.isActive ? (
                            <>
                              <Pause aria-hidden="true" /> Desativar
                            </>
                          ) : (
                            <>
                              <Play aria-hidden="true" /> Ativar
                            </>
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() =>
                            setEditingId((current) => (current === coupon.id ? null : coupon.id))
                          }
                        >
                          <Pencil aria-hidden="true" /> Editar
                        </Button>
                        {coupon.usageCount === 0 && (
                          <ConfirmDialog
                            title={`Excluir “${coupon.code}”?`}
                            description="A exclusão é permanente e será registrada na auditoria. Cupons com uso não podem ser excluídos."
                            confirmLabel="Excluir cupom"
                            destructive
                            onConfirm={() => remove(coupon)}
                            trigger={
                              <Button
                                type="button"
                                variant="ghost"
                                className="text-error hover:bg-error-light hover:text-error"
                              >
                                <Trash2 aria-hidden="true" /> Excluir
                              </Button>
                            }
                          />
                        )}
                      </div>
                    )}
                  </div>

                  <dl className="border-border grid gap-x-6 gap-y-3 border-t pt-4 text-sm sm:grid-cols-2 xl:grid-cols-5">
                    <div>
                      <dt className="text-text-secondary">Pedido mínimo</dt>
                      <dd className="text-text-primary mt-1 font-medium">
                        {coupon.minOrderValue ? formatCurrency(coupon.minOrderValue) : 'Sem mínimo'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-secondary">Usos</dt>
                      <dd className="text-text-primary mt-1 font-medium">
                        {coupon.usageCount}
                        {coupon.maxUsages === null ? ' · sem limite' : ` de ${coupon.maxUsages}`}
                      </dd>
                      {coupon.maxUsesPerCustomer ? (
                        <dd className="text-text-secondary mt-0.5 text-xs">
                          Até {coupon.maxUsesPerCustomer} por cliente
                        </dd>
                      ) : null}
                    </div>
                    <div>
                      <dt className="text-text-secondary">Desconto máximo</dt>
                      <dd className="text-text-primary mt-1 font-medium">
                        {coupon.type === 'PERCENTAGE' && coupon.maxDiscount
                          ? formatCurrency(coupon.maxDiscount)
                          : 'Sem limite adicional'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-secondary">Receita com o cupom</dt>
                      <dd className="text-text-primary mt-1 font-medium">
                        {serverCoupon.results && serverCoupon.results.orderCount > 0
                          ? formatCurrency(serverCoupon.results.revenue)
                          : 'Ainda sem pedidos'}
                      </dd>
                      {serverCoupon.results && serverCoupon.results.orderCount > 0 ? (
                        <dd className="text-text-secondary mt-0.5 text-xs">
                          {serverCoupon.results.orderCount}{' '}
                          {serverCoupon.results.orderCount === 1 ? 'pedido' : 'pedidos'} ·{' '}
                          {formatCurrency(serverCoupon.results.discount)} em descontos
                        </dd>
                      ) : null}
                    </div>
                    <div>
                      <dt className="text-text-secondary">Validade</dt>
                      <dd className="text-text-primary mt-1 flex items-start gap-2 font-medium">
                        <CalendarClock
                          className="text-text-muted mt-0.5 h-4 w-4 shrink-0"
                          aria-hidden="true"
                        />
                        <span>
                          {!start && !end
                            ? 'Sem prazo'
                            : `${start ? `De ${start}` : 'Imediata'}${end ? ` até ${end}` : ''}`}
                        </span>
                      </dd>
                    </div>
                  </dl>

                  {canEdit && coupon.usageCount > 0 && (
                    <p className="text-text-secondary text-sm">
                      Para preservar pedidos e auditoria, cupons utilizados podem ser desativados,
                      mas não excluídos.
                    </p>
                  )}
                </div>

                {canEdit && editingId === coupon.id && (
                  <div className="border-border border-t p-4 sm:p-5">
                    <CouponForm
                      timeZone={timeZone}
                      coupon={coupon}
                      onCancel={() => setEditingId(null)}
                      onSaved={() => setEditingId(null)}
                    />
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <nav
          aria-label="Paginação de cupons"
          className="flex items-center justify-between gap-3 pt-2"
        >
          {page > 1 ? (
            <Button asChild variant="outline">
              <Link href={pageHref(page - 1)}>Anterior</Link>
            </Button>
          ) : (
            <Button type="button" variant="outline" disabled>
              Anterior
            </Button>
          )}
          <p className="text-text-secondary text-sm">
            Página {page} de {totalPages}
          </p>
          {page < totalPages ? (
            <Button asChild variant="outline">
              <Link href={pageHref(page + 1)}>Próxima</Link>
            </Button>
          ) : (
            <Button type="button" variant="outline" disabled>
              Próxima
            </Button>
          )}
        </nav>
      )}
    </div>
  );
}
