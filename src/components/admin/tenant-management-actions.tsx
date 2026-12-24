'use client';

import { KeyRound, Pencil, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { toast } from 'sonner';

import {
  AdminFormField,
  toFieldErrors,
  type FieldErrors,
} from '@/components/admin/admin-form-field';
import { FormMessage } from '@/components/shared/form-message';
import { FormSubmitButton } from '@/components/shared/form-submit-button';
import { PreservingForm } from '@/components/shared/preserving-form';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  sendTenantMemberPasswordResetAction,
  setStoreActiveAction,
  updateTenantProfileAction,
} from '@/features/admin/actions';
import { TeamDirectory } from '@/features/team/components/team-directory';
import type { Team } from '@/server/services/team.service';

// =============================================================================
// Dados do estabelecimento
// =============================================================================

export function EditTenantProfileForm({
  tenantId,
  name,
  document,
}: {
  tenantId: string;
  name: string;
  document: string | null;
}) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Pencil aria-hidden="true" /> Editar dados
      </Button>
    );
  }

  function close() {
    setOpen(false);
    setMessage(null);
    setFieldErrors({});
  }

  return (
    <PreservingForm
      action={async (formData) => {
        setMessage(null);
        setFieldErrors({});
        const result = await updateTenantProfileAction(tenantId, formData);
        if (!result.success) {
          setFieldErrors(toFieldErrors(result.error.details));
          setMessage(result.error.message);
          return;
        }
        toast.success('Dados do estabelecimento atualizados.');
        close();
        router.refresh();
      }}
      aria-label="Editar dados do estabelecimento"
      className="border-border bg-surface-secondary w-full space-y-4 rounded-lg border p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-text-primary text-sm font-semibold">Dados do estabelecimento</h2>
        <Button type="button" variant="ghost" size="sm" onClick={close} aria-label="Cancelar">
          <X aria-hidden="true" />
        </Button>
      </div>
      <FormMessage message={message} />
      <AdminFormField
        id={`${id}-name`}
        name="name"
        label="Nome do estabelecimento"
        required
        maxLength={120}
        defaultValue={name}
        errors={fieldErrors.name}
      />
      <AdminFormField
        id={`${id}-document`}
        name="document"
        label="CPF ou CNPJ (opcional)"
        inputMode="numeric"
        maxLength={18}
        defaultValue={document ?? ''}
        errors={fieldErrors.document}
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={close}>
          Cancelar
        </Button>
        <FormSubmitButton pendingLabel="Salvando…">Salvar dados</FormSubmitButton>
      </div>
    </PreservingForm>
  );
}

// =============================================================================
// Acessos da equipe
// =============================================================================

/** Equipe do estabelecimento: a mesma lista do dono, com o envio de nova senha. */
export function TenantTeam({
  tenantId,
  team,
  now,
  timeZone,
}: {
  tenantId: string;
  team: Team;
  now: Date;
  timeZone: string;
}) {
  return (
    <TeamDirectory
      compact
      tenantId={tenantId}
      team={team}
      now={now}
      timeZone={timeZone}
      renderExtraActions={(member) =>
        member.status === 'ACTIVE' && member.email ? (
          <PasswordResetAction tenantId={tenantId} memberId={member.id} memberName={member.name} />
        ) : null
      }
    />
  );
}

function PasswordResetAction({
  tenantId,
  memberId,
  memberName,
}: {
  tenantId: string;
  memberId: string;
  memberName: string;
}) {
  async function sendReset() {
    const result = await sendTenantMemberPasswordResetAction(tenantId, memberId);
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    toast.success(`Link de nova senha enviado para ${result.data.email}.`);
    return true;
  }

  return (
    <ConfirmDialog
      title={`Enviar link de nova senha para ${memberName}?`}
      description="A pessoa recebe por e-mail um link para definir uma nova senha. A senha atual continua valendo até ela trocar."
      confirmLabel="Enviar link"
      pendingLabel="Enviando…"
      onConfirm={sendReset}
      trigger={
        <Button type="button" variant="outline" className="h-11 w-full">
          <KeyRound aria-hidden="true" /> Enviar nova senha
        </Button>
      }
    />
  );
}

// =============================================================================
// Lojas
// =============================================================================

export function StoreActiveAction({
  tenantId,
  storeId,
  storeName,
  isActive,
}: {
  tenantId: string;
  storeId: string;
  storeName: string;
  isActive: boolean;
}) {
  const router = useRouter();

  async function toggle() {
    const result = await setStoreActiveAction(tenantId, storeId, !isActive);
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    toast.success(isActive ? `${storeName} foi desativada.` : `${storeName} foi reativada.`);
    router.refresh();
    return true;
  }

  return (
    <ConfirmDialog
      title={isActive ? `Desativar ${storeName}?` : `Reativar ${storeName}?`}
      description={
        isActive
          ? 'O cardápio passa a mostrar a loja como indisponível e novos pedidos são bloqueados na hora. A equipe continua acessando o painel e os dados são mantidos.'
          : 'A loja volta a receber pedidos conforme o horário e o status definidos pela equipe.'
      }
      confirmLabel={isActive ? 'Desativar loja' : 'Reativar loja'}
      destructive={isActive}
      onConfirm={toggle}
      trigger={
        <Button type="button" variant={isActive ? 'ghost' : 'outline'} size="sm">
          {isActive ? 'Desativar loja' : 'Reativar loja'}
        </Button>
      }
    />
  );
}
