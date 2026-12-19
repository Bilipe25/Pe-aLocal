'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { scheduleLabel } from '@/domain/ai/promotion-facts';
import { useRouter } from 'next/navigation';
import { Archive, Eye, Pause, Pencil, Play, Plus } from 'lucide-react';
import { toast } from 'sonner';

import { EmptyState } from '@/components/shared/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AiPromoText } from '@/features/ai/components/ai-promo-text';
import {
  archiveComboAction,
  archiveCanonicalOfferAction,
  archiveProductPromotionAction,
  setOfferActiveAction,
} from '@/features/offers/actions';
import { formatCurrency } from '@/lib/utils';

interface ScheduleData {
  startsOn: string | null;
  endsOnExclusive: string | null;
  weekdays: string[];
  startMinute: number | null;
  endMinuteExclusive: number | null;
}

export type OfferListItem = (
  | {
      kind: 'COMBO';
      id: string;
      version: number;
      name: string;
      isActive: boolean;
      archivedAt: string | null;
      activeNow: boolean;
      regularPrice: number;
      offerPrice: number;
      schedule: ScheduleData;
      componentCount: number;
    }
  | {
      kind: 'PRODUCT_PROMOTION';
      id: string;
      version: number;
      name: string;
      isActive: boolean;
      archivedAt: string | null;
      activeNow: boolean;
      regularPrice: number;
      offerPrice: number;
      schedule: ScheduleData;
    }
  | {
      kind: 'CANONICAL';
      id: string;
      version: number;
      name: string;
      isActive: boolean;
      archivedAt: string | null;
      activeNow: boolean;
      technicalKind: string;
      legacyKind: 'COMBO' | 'PRODUCT_PROMOTION' | null;
      typeLabel: string;
      benefitLabel: string;
      schedule: ScheduleData;
    }
) & {
  performance?: {
    orderCount: number;
    grossRevenue: number;
    discountAmount: number;
    averageTicket: number;
  };
  unavailableReason?: string | null;
  ended?: boolean;
};

function status(offer: OfferListItem) {
  if (offer.archivedAt) return { label: 'Arquivada', variant: 'secondary' as const };
  if (offer.ended) return { label: 'Encerrada', variant: 'secondary' as const };
  if (!offer.isActive) return { label: 'Pausada', variant: 'warning' as const };
  if (offer.unavailableReason) return { label: 'Indisponível', variant: 'warning' as const };
  if (offer.activeNow) return { label: 'Ativa agora', variant: 'success' as const };
  return { label: 'Agendada', variant: 'outline' as const };
}

export function OffersManager({
  offers,
  canEdit,
  page,
  totalPages,
  total,
  aiEnabled = false,
}: {
  offers: OfferListItem[];
  canEdit: boolean;
  /** Mostra o "Divulgar com IA" nas ofertas que estão valendo. */
  aiEnabled?: boolean;
  page: number;
  totalPages: number;
  total: number;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, setPending] = useState<string | null>(null);
  // Pausar/ativar muda na hora; vale só para a versão da oferta que foi tocada,
  // então some sozinho quando a lista volta do servidor com a versão nova.
  const [optimisticActive, setOptimisticActive] = useState<{
    id: string;
    version: number;
    isActive: boolean;
  } | null>(null);
  const pendingRef = useRef(false);
  function href(patch: Record<string, string>) {
    const query = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) query.set(key, value);
    return `/dashboard/offers?${query}`;
  }

  async function toggle(offer: OfferListItem) {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(offer.id);
    setOptimisticActive({ id: offer.id, version: offer.version, isActive: !offer.isActive });
    try {
      const actionKind = offer.kind;
      const result = await setOfferActiveAction(
        actionKind,
        offer.id,
        offer.version,
        !offer.isActive,
      );
      if (!result.success) {
        setOptimisticActive(null);
        return toast.error(result.error.message);
      }
      toast.success(offer.isActive ? 'Oferta pausada.' : 'Oferta ativada.');
      router.refresh();
    } catch {
      setOptimisticActive(null);
      toast.error('Não foi possível atualizar. Tente novamente.');
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  }

  async function archive(offer: OfferListItem) {
    if (pendingRef.current) return false;
    pendingRef.current = true;
    setPending(offer.id);
    try {
      return await archiveRequest(offer);
    } catch {
      toast.error('Não foi possível arquivar. Tente novamente.');
      return false;
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  }
  async function archiveRequest(offer: OfferListItem) {
    if (offer.kind === 'CANONICAL') {
      const result = await archiveCanonicalOfferAction(offer.id, offer.version);
      if (!result.success) {
        toast.error(result.error.message);
        return false;
      }
      toast.success('Oferta arquivada.');
      router.refresh();
      return true;
    }
    const result =
      offer.kind === 'COMBO'
        ? await archiveComboAction(offer.id, offer.version)
        : await archiveProductPromotionAction(offer.id, offer.version);
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    toast.success('Oferta arquivada.');
    router.refresh();
    return true;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-text-secondary text-sm">
          {total} {total === 1 ? 'oferta cadastrada' : 'ofertas cadastradas'} nesta loja.
        </p>
        {canEdit && (
          <Button asChild>
            <Link href="/dashboard/offers/new">
              <Plus aria-hidden="true" /> Criar oferta
            </Link>
          </Button>
        )}
      </div>
      <form action="/dashboard/offers" className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm">
          Tipo
          <select
            aria-label="Filtrar tipo"
            name="kind"
            defaultValue={searchParams.get('kind') ?? 'ALL'}
            className="border-border bg-surface block min-h-11 rounded-lg border px-3 text-base"
          >
            <option value="ALL">Todos</option>
            <option value="COMBO">Combos</option>
            <option value="PRODUCT_PROMOTION">Ofertas automáticas</option>
          </select>
        </label>
        <label className="space-y-1 text-sm">
          Status
          <select
            aria-label="Filtrar status"
            name="status"
            defaultValue={searchParams.get('status') ?? 'ALL'}
            className="border-border bg-surface block min-h-11 rounded-lg border px-3 text-base"
          >
            <option value="ALL">Todos</option>
            <option value="ACTIVE">Publicadas</option>
            <option value="PAUSED">Pausadas</option>
            <option value="ARCHIVED">Arquivadas</option>
          </select>
        </label>
        <input type="hidden" name="period" value={searchParams.get('period') ?? '30'} />
        <Button type="submit" variant="outline">
          Aplicar filtros
        </Button>
      </form>
      {!canEdit && (
        <div className="border-info/25 bg-info-light text-text-primary flex items-start gap-3 rounded-lg border p-3 text-sm">
          <Eye className="text-info mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Seu perfil pode consultar ofertas. Proprietários e gerentes podem publicar ou alterar.
          </p>
        </div>
      )}
      {offers.length === 0 ? (
        <EmptyState
          illustration="ticket"
          title="Nenhuma oferta cadastrada"
          description={
            canEdit
              ? 'Publique um combo ou aplique um preço promocional a um produto.'
              : 'Ainda não há ofertas para consultar.'
          }
        />
      ) : (
        <div className="border-border bg-surface overflow-hidden rounded-xl border">
          <div className="text-text-secondary border-border hidden grid-cols-[minmax(13rem,1.5fr)_8rem_10rem_minmax(13rem,1fr)_8rem_auto] gap-4 border-b px-4 py-3 text-xs font-semibold tracking-wide lg:grid">
            <span>Oferta</span>
            <span>Tipo</span>
            <span>Preço</span>
            <span>Agenda</span>
            <span>Status</span>
            <span className="sr-only">Ações</span>
          </div>
          {offers.map((serverOffer) => {
            const optimistic =
              optimisticActive?.id === serverOffer.id &&
              optimisticActive.version === serverOffer.version
                ? optimisticActive
                : null;
            const offer = optimistic
              ? { ...serverOffer, isActive: optimistic.isActive }
              : serverOffer;
            // Ao ativar, só o servidor sabe se fica "Ativa agora" ou "Agendada".
            const currentStatus =
              optimistic?.isActive === true
                ? { label: 'Ativando…', variant: 'outline' as const }
                : status(offer);
            const editHref =
              offer.kind === 'CANONICAL'
                ? `/dashboard/offers/${offer.id}`
                : offer.kind === 'COMBO'
                  ? `/dashboard/offers/combos/${offer.id}`
                  : offer.kind === 'PRODUCT_PROMOTION'
                    ? `/dashboard/offers/promotions/${offer.id}`
                    : null;
            return (
              <article
                key={`${offer.kind}-${offer.id}`}
                className="border-border grid gap-3 border-b p-4 last:border-b-0 lg:grid-cols-[minmax(13rem,1.5fr)_8rem_10rem_minmax(13rem,1fr)_8rem_auto] lg:items-center lg:gap-4"
              >
                <div className="min-w-0">
                  <h2 className="text-text-primary truncate font-semibold">{offer.name}</h2>
                  <p className="text-success mt-1 text-sm font-medium">
                    {offer.kind === 'CANONICAL'
                      ? offer.benefitLabel
                      : `Economia de ${formatCurrency(Math.max(0, offer.regularPrice - offer.offerPrice))}`}
                  </p>
                  {offer.performance && (
                    <p className="text-text-secondary mt-1 text-xs">
                      {offer.performance.orderCount}{' '}
                      {offer.performance.orderCount === 1 ? 'pedido' : 'pedidos'} ·{' '}
                      {formatCurrency(offer.performance.grossRevenue)} em pedidos ·{' '}
                      {formatCurrency(offer.performance.discountAmount)} concedidos
                    </p>
                  )}
                </div>
                <p className="text-text-secondary text-sm">
                  {offer.kind === 'COMBO'
                    ? `Combo · ${offer.componentCount} itens`
                    : offer.kind === 'CANONICAL'
                      ? offer.typeLabel
                      : 'Promoção'}
                </p>
                <div className="text-sm">
                  {offer.kind === 'CANONICAL' ? (
                    <span className="text-text-primary font-semibold">Automática</span>
                  ) : (
                    <>
                      <span className="text-text-muted block line-through">
                        {formatCurrency(offer.regularPrice)}
                      </span>
                      <span className="text-text-primary font-semibold">
                        {formatCurrency(offer.offerPrice)}
                      </span>
                    </>
                  )}
                </div>
                <p className="text-text-secondary text-sm">{scheduleLabel(offer.schedule)}</p>
                <div>
                  <Badge variant={currentStatus.variant}>{currentStatus.label}</Badge>
                  {offer.unavailableReason && (
                    <p className="text-text-secondary mt-1 text-sm">{offer.unavailableReason}</p>
                  )}
                </div>
                {canEdit && !offer.archivedAt ? (
                  <div className="flex flex-wrap gap-1 lg:justify-end">
                    {aiEnabled &&
                    offer.isActive &&
                    !offer.ended &&
                    !offer.archivedAt &&
                    !offer.unavailableReason ? (
                      <AiPromoText
                        compact
                        facts={{ kind: 'OFFER', title: offer.name, id: offer.id }}
                        key={offer.version}
                      />
                    ) : null}
                    {editHref && (
                      <Button asChild type="button" variant="ghost" size="icon">
                        <Link href={editHref} aria-label={`Editar ${offer.name}`}>
                          <Pencil aria-hidden="true" />
                        </Link>
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={pending !== null}
                      onClick={() => toggle(offer)}
                      aria-label={offer.isActive ? `Pausar ${offer.name}` : `Ativar ${offer.name}`}
                    >
                      {offer.isActive ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                    </Button>
                    <ConfirmDialog
                      title={`Arquivar “${offer.name}”?`}
                      description="A oferta sai da vitrine, mas pedidos anteriores preservam seus valores e componentes."
                      confirmLabel="Arquivar oferta"
                      onConfirm={() => archive(offer)}
                      trigger={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Arquivar ${offer.name}`}
                          disabled={pending !== null}
                        >
                          <Archive aria-hidden="true" />
                        </Button>
                      }
                    />
                  </div>
                ) : (
                  <span />
                )}
              </article>
            );
          })}
        </div>
      )}
      {totalPages > 1 && (
        <nav
          aria-label="Paginação de ofertas"
          className="flex items-center justify-between gap-3 pt-2"
        >
          <Button asChild={page > 1} variant="outline" disabled={page <= 1}>
            {page > 1 ? <Link href={href({ page: String(page - 1) })}>Anterior</Link> : 'Anterior'}
          </Button>
          <p className="text-text-secondary text-sm">
            Página {page} de {totalPages}
          </p>
          <Button asChild={page < totalPages} variant="outline" disabled={page >= totalPages}>
            {page < totalPages ? (
              <Link href={href({ page: String(page + 1) })}>Próxima</Link>
            ) : (
              'Próxima'
            )}
          </Button>
        </nav>
      )}
    </div>
  );
}
