'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useStops } from '@/features/deliveries/components/courier-office';
import { Bike } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { CourierDialog } from '@/components/dashboard/courier-dialog';
import { Button } from '@/components/ui/button';
import { assignCourierAction } from '@/features/orders/admin-actions';
import { useCouriers } from '@/hooks/use-couriers';
import { invalidateOperationalOrderData } from '@/lib/query/invalidation';
import type { OrderDetailsDTO } from '@/types/order-query';

/** Entregador do pedido no detalhe, com a troca enquanto ele está na rua. */
export function OrderCourierRow({ order, storeId }: { order: OrderDetailsDTO; storeId: string }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const stop = useStops(storeId).data?.find((s) => s.orderId === order.id);
  const canAssign = Boolean(order.allowedActions.assignCourier);
  const { couriers } = useCouriers(storeId, canAssign);
  const courier = order.courier ?? null;
  const canChoose = canAssign && couriers.some((option) => option.id !== courier?.id);

  // Loja sem entregadores no sistema: nada muda no detalhe.
  if (!courier && !canChoose) return null;

  async function assign(courierId: string | null) {
    try {
      const result = await assignCourierAction({ orderId: order.id, courierId });
      if (!result.success) {
        toast.error(result.error.message);
        return false;
      }
      const name = result.data.courier?.name;
      toast.success(
        name
          ? `#${order.orderNumber} agora está com ${name}.`
          : `#${order.orderNumber} ficou sem entregador.`,
      );
      return true;
    } catch {
      toast.error('Não foi possível trocar o entregador. Confira a conexão e tente de novo.');
      return false;
    } finally {
      void queryClient.invalidateQueries({ queryKey: ['orders', storeId, 'couriers'] });
      void invalidateOperationalOrderData(queryClient, { storeId, orderId: order.id });
    }
  }

  return (
    <div className="border-border mt-3 flex items-center gap-2 border-t pt-3 text-sm">
      <Bike className="text-text-muted h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-text-secondary text-xs font-medium">Entregador</p>
        <p className="text-text-primary mt-0.5 font-medium wrap-anywhere">
          {courier?.name ?? 'Sem entregador'}
        </p>
        {stop && (
          <p>
            Desde {new Date(stop.assignedAt).toLocaleString('pt-BR')}{' '}
            {stop.dueAt ? '· Confirmando entrega' : ''}
          </p>
        )}
        {stop?.issue && (
          <p role="alert" className="text-destructive font-bold">
            Problema na entrega · {stop.issue} {stop.note}
          </p>
        )}
      </div>
      {canChoose || (canAssign && courier) ? (
        <>
          <Button variant="outline" size="sm" data-order-print-hide onClick={() => setOpen(true)}>
            {courier ? 'Trocar' : 'Escolher'}
          </Button>
          <CourierDialog
            open={open}
            onOpenChange={setOpen}
            orderNumber={order.orderNumber}
            couriers={couriers}
            currentId={courier?.id}
            noneLabel={courier ? 'Deixar sem entregador' : undefined}
            onChoose={assign}
          />
        </>
      ) : null}
    </div>
  );
}
