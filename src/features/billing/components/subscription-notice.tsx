import { AlertTriangle, Clock, MessageCircle } from 'lucide-react';

import { shouldWarnAboutSubscription } from '@/domain/billing/subscription';
import { MARKETING_WHATSAPP_NUMBER } from '@/content/marketing';
import { formatCurrency } from '@/lib/utils';
import { getStoreSubscriptionOverview } from '@/server/services/store-subscription.service';

function formatDay(date: Date) {
  return date.toLocaleDateString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
  });
}

function paymentLink(storeName: string, planLabel: string, price: string) {
  const text = `Olá! Quero pagar a mensalidade da loja ${storeName} no PedidoLocal (plano ${planLabel}, ${price}/mês).`;
  return `https://wa.me/${MARKETING_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

/**
 * Aviso de fim do teste ou de mensalidade vencida. Some quando a loja está em
 * dia ou ainda longe do vencimento; lojas sem cobrança registrada não veem nada.
 * Quem não pode ver o plano só é avisado de que a loja parou de receber pedidos,
 * sem plano, valor nem botão de pagamento.
 */
export async function SubscriptionNotice({
  tenantId,
  storeId,
  storeName,
  canViewPlan,
}: {
  tenantId: string;
  storeId: string;
  storeName: string;
  canViewPlan: boolean;
}) {
  const overview = await getStoreSubscriptionOverview(tenantId, storeId).catch(() => null);
  if (!overview || !shouldWarnAboutSubscription(overview.state)) return null;

  const price = formatCurrency(overview.monthlyPriceCents);
  const href = paymentLink(storeName, overview.planLabel, price);
  const expired = overview.state.kind === 'EXPIRED';
  if (!canViewPlan && !expired) return null;

  const title = expired
    ? canViewPlan
      ? 'Sua loja não está recebendo pedidos'
      : 'A loja não está recebendo pedidos'
    : overview.state.kind === 'TRIAL' && overview.state.daysLeft <= 1
      ? 'Seu mês grátis termina hoje'
      : overview.state.kind === 'TRIAL'
        ? `Seu mês grátis termina em ${overview.state.daysLeft} dias`
        : '';
  const message = !canViewPlan
    ? 'Avise o proprietário para que a loja volte a receber pedidos.'
    : expired
      ? `O período de ${storeName} terminou${
          overview.state.kind === 'EXPIRED' && overview.state.endedAt
            ? ` em ${formatDay(overview.state.endedAt)}`
            : ''
        }. O painel, o cardápio e os dados continuam aqui. Pague a mensalidade do plano ${overview.planLabel} (${price}) e a loja volta a receber pedidos.`
      : `Até ${
          overview.state.kind === 'TRIAL' ? formatDay(overview.state.endsAt) : ''
        } está tudo liberado. Para continuar recebendo pedidos depois, pague a mensalidade do plano ${overview.planLabel} (${price}/mês).`;

  return (
    <section
      aria-labelledby="subscription-notice-title"
      className={`mb-4 flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
        expired
          ? 'border-error/30 bg-error-light text-error'
          : 'border-warning/30 bg-warning-light text-warning'
      }`}
    >
      <div className="flex items-start gap-3">
        {expired ? (
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        ) : (
          <Clock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        )}
        <div>
          <h2 id="subscription-notice-title" className="font-semibold">
            {title}
          </h2>
          <p className="text-text-primary mt-1 text-sm">{message}</p>
        </div>
      </div>
      {canViewPlan ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#1f8f4e] px-4 text-sm font-semibold text-white hover:bg-[#19773f]"
        >
          <MessageCircle className="h-4 w-4" aria-hidden="true" />
          Pagar pelo WhatsApp
          <span className="sr-only"> (abre em nova aba)</span>
        </a>
      ) : null}
    </section>
  );
}
