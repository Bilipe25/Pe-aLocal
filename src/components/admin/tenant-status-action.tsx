'use client';

import type { TenantStatus } from '@prisma/client';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { changeTenantStatusAction } from '@/features/admin/actions';

export function TenantStatusAction({
  tenantId,
  tenantName,
  status,
  compact = false,
}: {
  tenantId: string;
  tenantName: string;
  status: TenantStatus;
  compact?: boolean;
}) {
  const router = useRouter();
  const suspend = status === 'ACTIVE';
  const nextStatus = suspend ? 'SUSPENDED' : 'ACTIVE';

  async function changeStatus() {
    try {
      const result = await changeTenantStatusAction(tenantId, nextStatus);
      if (!result.success) {
        toast.error(result.error.message);
        return false;
      }
      toast.success(
        suspend
          ? `${tenantName} foi suspenso. O cardápio já mostra a loja como indisponível.`
          : `${tenantName} foi ativado. A equipe volta a ter acesso ao painel.`,
      );
      router.refresh();
      return true;
    } catch {
      toast.error('Não foi possível alterar o status do estabelecimento. Tente novamente.');
      return false;
    }
  }

  return (
    <ConfirmDialog
      title={suspend ? `Suspender ${tenantName}?` : `Ativar ${tenantName}?`}
      description={
        suspend
          ? 'A equipe perderá o acesso ao painel e as lojas deixarão de receber pedidos até a reativação. Esta ação será registrada nos logs de auditoria.'
          : 'A equipe voltará a ter acesso ao painel e as lojas voltarão a receber pedidos conforme o horário. Esta ação será registrada nos logs de auditoria.'
      }
      confirmLabel={suspend ? 'Suspender estabelecimento' : 'Ativar estabelecimento'}
      destructive={suspend}
      onConfirm={changeStatus}
      trigger={
        <Button
          type="button"
          variant={suspend ? 'destructive' : 'outline'}
          size="sm"
          className={compact ? 'w-full sm:w-auto' : undefined}
        >
          {suspend ? 'Suspender' : 'Ativar'}
        </Button>
      }
    />
  );
}
