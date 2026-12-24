'use client';

import { Check, Copy, Loader2, Send, ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { pinLinkMessage } from '@/domain/team/pin-access';
import { createTeamInviteAction } from '@/features/team/actions';
import {
  KitchenNotIncluded,
  TablesNotIncluded,
} from '@/features/team/components/kitchen-not-included';
import { RolePicker } from '@/features/team/components/role-picker';
import { TeamPanel } from '@/features/team/components/team-panel';
import { ROLE_PRESENTATION } from '@/features/team/presentation';
import { formatPhoneInput } from '@/lib/brazil';
import { createTeamInviteSchema } from '@/schemas/team';
import type { TeamPinLink } from '@/server/services/team-invite.service';
import type { Team } from '@/server/services/team.service';

const FOOTER_STYLE = { paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' };

/** Dados de quem vai entrar na equipe. */
export function InvitePanel({
  tenantId,
  team,
  onCreated,
  onRequestClose,
}: {
  tenantId: string;
  team: Team;
  onCreated: (link: TeamPinLink) => void;
  onRequestClose: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState(team.invitableRoles[0]!);
  const [errors, setErrors] = useState<Partial<Record<'name' | 'phone', string>>>({});
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = createTeamInviteSchema.safeParse({ name, phone, role });
    if (!parsed.success) {
      const { fieldErrors } = parsed.error.flatten();
      setErrors({ name: fieldErrors.name?.[0], phone: fieldErrors.phone?.[0] });
      return;
    }
    setSaving(true);
    try {
      const result = await createTeamInviteAction(tenantId, parsed.data);
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      onCreated(result.data);
      router.refresh();
    } catch {
      toast.error('Não foi possível criar o convite. Confira a conexão e tente de novo.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <TeamPanel
      title="Convidar pessoa"
      description="Ela recebe um link, cria um PIN e entra"
      onRequestClose={onRequestClose}
    >
      <form
        noValidate
        onSubmit={submit}
        className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 pt-2 sm:px-5"
        style={FOOTER_STYLE}
      >
        <div className="space-y-2">
          <Label htmlFor="invite-name">Nome</Label>
          <Input
            id="invite-name"
            value={name}
            autoComplete="off"
            maxLength={80}
            readOnly={saving}
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? 'invite-name-error' : undefined}
            onChange={(event) => {
              setName(event.target.value);
              setErrors((current) => ({ ...current, name: undefined }));
            }}
          />
          {errors.name ? (
            <p id="invite-name-error" role="alert" className="text-error text-sm">
              {errors.name}
            </p>
          ) : null}
        </div>
        <div className="space-y-2">
          <Label htmlFor="invite-phone">WhatsApp</Label>
          <Input
            id="invite-phone"
            type="tel"
            inputMode="tel"
            placeholder="(00) 00000-0000"
            value={phone}
            autoComplete="off"
            readOnly={saving}
            aria-invalid={Boolean(errors.phone)}
            aria-describedby={errors.phone ? 'invite-phone-error' : undefined}
            onChange={(event) => {
              setPhone(formatPhoneInput(event.target.value));
              setErrors((current) => ({ ...current, phone: undefined }));
            }}
          />
          {errors.phone ? (
            <p id="invite-phone-error" role="alert" className="text-error text-sm">
              {errors.phone}
            </p>
          ) : null}
        </div>
        <div>
          {team.invitableRoles.length > 1 ? (
            <RolePicker options={team.invitableRoles} value={role} onChange={setRole} />
          ) : (
            <p className="text-text-primary font-semibold">
              Papel: {ROLE_PRESENTATION[role].label}
            </p>
          )}
          <p className="text-text-secondary mt-2 text-sm">{ROLE_PRESENTATION[role].summary}</p>
          {role === 'KITCHEN' && !team.kitchenIncluded ? <KitchenNotIncluded /> : null}
          {role === 'WAITER' && !team.tablesIncluded ? <TablesNotIncluded /> : null}
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={saving} aria-busy={saving}>
          {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {saving ? 'Criando…' : 'Criar convite'}
        </Button>
      </form>
    </TeamPanel>
  );
}

/** O link recém-criado, pronto para enviar. Depois de fechar, só gerando outro. */
export function PinLinkPanel({
  link,
  teamName,
  onRequestClose,
}: {
  link: TeamPinLink;
  teamName: string;
  onRequestClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const message = pinLinkMessage({ name: link.name, teamName, url: link.url });

  async function copy() {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      toast.success('Link copiado.');
    } catch {
      toast.error('Não deu para copiar. Selecione o link na mensagem e copie.');
    }
  }

  return (
    <TeamPanel
      title="Link pronto"
      description={`Envie para ${link.name}`}
      onRequestClose={onRequestClose}
    >
      <div
        className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pt-2 sm:px-5"
        style={FOOTER_STYLE}
      >
        <div>
          <h3 className="text-text-primary font-semibold">Mensagem</h3>
          <p className="bg-surface-secondary text-text-primary mt-2 rounded-xl p-4 text-sm leading-6 wrap-anywhere whitespace-pre-line select-text">
            {message}
          </p>
        </div>
        <p className="text-text-secondary flex items-start gap-2 text-sm">
          <ShieldCheck className="size-5 shrink-0" aria-hidden="true" />
          Por segurança, este link não aparece de novo. Se precisar, gere outro.
        </p>
        <div className="space-y-2">
          <Button asChild size="lg" className="w-full">
            <a
              href={`https://wa.me/${link.phone ?? ''}?text=${encodeURIComponent(message)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Send aria-hidden="true" /> Enviar pelo WhatsApp
            </a>
          </Button>
          <Button variant="outline" size="lg" className="w-full" onClick={copy}>
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copied ? 'Link copiado' : 'Copiar link'}
          </Button>
        </div>
      </div>
    </TeamPanel>
  );
}
