'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { runOrderQuery } from '@/features/orders/query-client';
import type { PrintAlertsDTO } from '@/types/order-printing';

import { printOrder } from './print-order';

type AlertItem = PrintAlertsDTO['items'][number];

function copiesLabel(copies: AlertItem['copies']) {
  if (copies.includes('CANCELLATION')) return 'papel de cancelado';
  if (copies.length > 1) return 'as duas vias';
  return copies[0] === 'COURIER' ? 'via do entregador' : 'via da cozinha';
}

/** Comandas que a impressão automática não confirmou. Nada aqui sai sozinho de novo. */
export function PrintAlerts({ storeId }: { storeId: string }) {
  const queryClient = useQueryClient();
  const queryKey = ['print-alerts', storeId];
  const { data } = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const result = await runOrderQuery('printAlerts', undefined, signal);
      if (!result.success) throw new Error(result.error.message);
      return result.data;
    },
    // Loja sem impressão automática não fica perguntando.
    refetchInterval: (query) => (query.state.data?.enabled ? 60_000 : false),
    refetchIntervalInBackground: false,
  });
  const resolve = useMutation({
    mutationFn: async ({ item, print }: { item: AlertItem; print: boolean }) => {
      // Imprimir já registra a via, e o aviso some sozinho.
      if (print) return printOrder(item.orderId, item.copies);
      const { orderId, copies } = item;
      const result = await runOrderQuery('printDismiss', { orderId, copies });
      if (!result.success) throw new Error(result.error.message);
    },
    onError: (error) =>
      toast.error('Não foi possível resolver o aviso.', { description: error.message }),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  if (!data?.enabled || (!data.stationProblem && data.items.length === 0)) return null;
  return (
    <section
      aria-label="Conferir impressão"
      className="border-border bg-warning-light space-y-3 rounded-xl border p-3"
    >
      {data.stationProblem ? (
        <p className="text-text-primary text-sm" role="status">
          <strong>A impressão automática está parada.</strong>{' '}
          {data.stationProblem.name
            ? `Abra o painel no computador “${data.stationProblem.name}”.`
            : 'Escolha em Minha loja, Impressão de comandas, o computador que imprime.'}
        </p>
      ) : null}
      {data.items.length ? (
        <>
          <h2 className="text-text-primary flex items-center gap-2 font-semibold">
            <Printer className="size-4" aria-hidden="true" /> Conferir impressão
          </h2>
          <ul className="space-y-2">
            {data.items.map((item) => (
              <li
                key={item.orderId}
                className="flex flex-wrap items-center justify-between gap-2 text-sm"
              >
                <span>
                  <strong>Pedido #{item.orderNumber}</strong> · {copiesLabel(item.copies)} ·{' '}
                  {item.reason === 'NOT_PRINTED' ? 'não saiu' : 'não sabemos se saiu'}
                </span>
                <span className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={resolve.isPending}
                    aria-label={`Imprimir pedido ${item.orderNumber}`}
                    onClick={() => resolve.mutate({ item, print: true })}
                  >
                    Imprimir
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={resolve.isPending}
                    aria-label={`Dispensar aviso do pedido ${item.orderNumber}`}
                    onClick={() => resolve.mutate({ item, print: false })}
                  >
                    Não precisa
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
