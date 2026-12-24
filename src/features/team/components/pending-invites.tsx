'use client';

import { Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { cancelTeamInviteAction, resendTeamInviteAction } from '@/features/team/actions';
import { formatInviteDeadline, ROLE_PRESENTATION } from '@/features/team/presentation';
import { cn } from '@/lib/utils';
import type { TeamPinLink } from '@/server/services/team-invite.service';
import type { PendingTeamInvite } from '@/server/services/team.service';

/** Quem foi convidado e ainda não criou o PIN. */
export function PendingInvites({
  tenantId,
  invites,
  canResend,
  now,
  timeZone,
  compact,
  onPinLink,
}: {
  tenantId: string;
  invites: PendingTeamInvite[];
  canResend: boolean;
  now: Date;
  timeZone: string;
  compact: boolean;
  onPinLink: (link: TeamPinLink) => void;
}) {
  const router = useRouter();
  const [resendingId, setResendingId] = useState<string | null>(null);

  async function resend(inviteId: string) {
    setResendingId(inviteId);
    try {
      const result = await resendTeamInviteAction(tenantId, inviteId);
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      onPinLink(result.data);
      router.refresh();
    } catch {
      toast.error('Não foi possível reenviar. Confira a conexão e tente de novo.');
    } finally {
      setResendingId(null);
    }
  }

  async function cancel(invite: PendingTeamInvite) {
    const result = await cancelTeamInviteAction(tenantId, invite.id);
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    toast.success(`Convite de ${invite.name} cancelado.`);
    router.refresh();
    return true;
  }

  return (
    <section aria-label="Convites pendentes" className={compact ? 'px-5 pt-4' : 'mb-4'}>
      <ul className="border-border bg-surface divide-border divide-y rounded-xl border">
        {invites.map((invite) => (
          <li
            key={invite.id}
            className="flex flex-col gap-3 px-4 py-3 @lg:flex-row @lg:items-center @lg:px-5"
          >
            <div className="min-w-0 flex-1">
              <p className="text-text-primary leading-5 font-semibold wrap-anywhere">
                {invite.name}
              </p>
              <p className="text-text-secondary text-sm">
                {ROLE_PRESENTATION[invite.role].label} ·{' '}
                {formatInviteDeadline(invite.expiresAt, now, timeZone)}
              </p>
            </div>
            <div className={cn('grid gap-2 @lg:flex', canResend ? 'grid-cols-2' : 'grid-cols-1')}>
              {canResend ? (
                <Button
                  variant="outline"
                  className="h-11"
                  disabled={resendingId !== null}
                  aria-busy={resendingId === invite.id}
                  aria-label={`Reenviar convite de ${invite.name}`}
                  onClick={() => resend(invite.id)}
                >
                  {resendingId === invite.id ? (
                    <Loader2 className="animate-spin" aria-hidden="true" />
                  ) : null}
                  Reenviar
                </Button>
              ) : null}
              <ConfirmDialog
                title={`Cancelar o convite de ${invite.name}?`}
                description="O link enviado deixa de funcionar."
                confirmLabel="Cancelar convite"
                cancelLabel="Voltar"
                pendingLabel="Cancelando…"
                destructive
                onConfirm={() => cancel(invite)}
                trigger={
                  <Button
                    variant="ghost"
                    className="text-text-secondary h-11"
                    aria-label={`Cancelar convite de ${invite.name}`}
                  >
                    Cancelar
                  </Button>
                }
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
