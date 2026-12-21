'use client';

import { AlertTriangle } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { paymentAlertCopy } from '@/features/stores/payment-alert-copy';

export interface PaymentProviderAlertItem {
  id: string;
  code: string;
  priority: 'HIGH' | 'CRITICAL';
  occurrenceCount: number;
  lastOccurredAt: string;
  orderId: string | null;
  orderNumber: number | null;
  /** Só na visão da plataforma. */
  context?: string | null;
}

type ResolveResult = { success: true } | { success: false; error: { message: string } };

function formatMoment(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  })
    .format(new Date(value))
    .replace(',', ' às');
}

/**
 * Lista de alertas de pagamento online abertos, com o que fazer em cada um.
 * Sem alertas não renderiza nada.
 */
export function PaymentProviderAlerts({
  alerts,
  timeZone,
  linkOrders = false,
  onResolve,
  title = 'Pagamentos que precisam da sua atenção',
}: {
  alerts: PaymentProviderAlertItem[];
  timeZone: string;
  /** Mostra o link para abrir o pedido (painel da loja). */
  linkOrders?: boolean;
  onResolve?: (alertId: string) => Promise<ResolveResult>;
  title?: string;
}) {
  const router = useRouter();
  const [resolving, setResolving] = useState<string | null>(null);
  if (alerts.length === 0) return null;

  async function resolve(alertId: string) {
    if (!onResolve) return;
    setResolving(alertId);
    try {
      const result = await onResolve(alertId);
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      toast.success('Alerta marcado como resolvido.');
      router.refresh();
    } catch {
      toast.error('Não foi possível marcar como resolvido. Tente novamente.');
    } finally {
      setResolving(null);
    }
  }

  return (
    <section
      className="border-error/30 bg-error-light/40 mb-4 rounded-xl border p-4"
      aria-labelledby="payment-alerts-heading"
    >
      <h2
        id="payment-alerts-heading"
        className="text-text-primary flex items-center gap-2 font-semibold"
      >
        <AlertTriangle className="text-error size-5 shrink-0" aria-hidden="true" />
        {title}
      </h2>
      <ul className="mt-3 space-y-3">
        {alerts.map((alert) => {
          const copy = paymentAlertCopy(alert.code);
          return (
            <li
              key={alert.id}
              className="border-border bg-surface rounded-lg border p-3 text-sm"
              data-priority={alert.priority}
            >
              <p className="text-text-primary font-semibold">
                {alert.priority === 'CRITICAL' ? (
                  <span className="bg-error mr-2 rounded px-1.5 py-0.5 text-xs text-white">
                    Urgente
                  </span>
                ) : null}
                {copy.title}
              </p>
              <p className="text-text-secondary mt-1">{copy.action}</p>
              <p className="text-text-muted mt-1.5 text-xs">
                {alert.context ? `${alert.context} · ` : ''}
                {alert.orderNumber !== null ? (
                  alert.orderId && linkOrders ? (
                    <Link
                      href={`/dashboard/orders?order=${encodeURIComponent(alert.orderId)}`}
                      className="underline"
                    >
                      Pedido #{String(alert.orderNumber).padStart(4, '0')}
                    </Link>
                  ) : (
                    `Pedido #${String(alert.orderNumber).padStart(4, '0')}`
                  )
                ) : null}
                {alert.orderNumber !== null ? ' · ' : ''}
                {formatMoment(alert.lastOccurredAt, timeZone)}
                {alert.occurrenceCount > 1 ? ` · ${alert.occurrenceCount} vezes` : ''}
              </p>
              {onResolve ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  disabled={resolving === alert.id}
                  onClick={() => void resolve(alert.id)}
                >
                  {resolving === alert.id ? 'Salvando…' : 'Marcar como resolvido'}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
