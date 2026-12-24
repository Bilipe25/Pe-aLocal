'use client';

import { Loader2, RotateCw } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { isEasyPin } from '@/domain/team/pin-access';
import { PinInput } from '@/features/team/components/pin-input';
import { ROLE_PRESENTATION } from '@/features/team/presentation';
import { sendTeamAccess } from '@/features/team/team-access-client';
import type { TenantRole } from '@/server/permissions';

interface Invite {
  name: string;
  role: TenantRole;
  teamName: string;
  isNewPin: boolean;
  signedInAs: string | null;
}

/** O código vem depois do `#` e só sai do navegador no corpo da requisição. */
export function InviteAcceptance() {
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<{ invite?: Invite; error?: string }>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    const code = window.location.hash.slice(1);
    void sendTeamAccess<Invite>('/api/auth/convite', 'POST', { token: code }).then((result) => {
      if (!current) return;
      setToken(code);
      setState(result.ok ? { invite: result.data } : { error: result.message });
    });
    return () => {
      current = false;
    };
  }, [attempt]);

  if (state.error) {
    return (
      <InviteCard title="Não deu para abrir">
        <p role="alert" className="text-text-primary text-center text-sm">
          {state.error}
        </p>
        <Button
          variant="outline"
          className="mt-5 w-full"
          onClick={() => {
            setState({});
            setAttempt((value) => value + 1);
          }}
        >
          <RotateCw aria-hidden="true" /> Tentar de novo
        </Button>
      </InviteCard>
    );
  }
  if (!state.invite || !token) {
    return (
      <InviteCard title="Abrindo seu acesso">
        <p
          role="status"
          className="text-text-secondary flex items-center justify-center gap-2 py-6 text-sm"
        >
          <Loader2 className="size-5 animate-spin" aria-hidden="true" /> Carregando…
        </p>
      </InviteCard>
    );
  }

  const { invite } = state;
  const firstName = invite.name.trim().split(/\s+/)[0];
  return (
    <InviteCard
      eyebrow={invite.teamName}
      title={`Oi, ${firstName}`}
      description={
        invite.isNewPin
          ? 'Crie um novo PIN de quatro números para entrar.'
          : `Você entra na equipe como ${ROLE_PRESENTATION[invite.role].label.toLocaleLowerCase('pt-BR')}. Crie um PIN de quatro números.`
      }
    >
      <CreatePinForm token={token} signedInAs={invite.signedInAs} />
    </InviteCard>
  );
}

function InviteCard({
  eyebrow = 'Acesso da equipe',
  title,
  description,
  children,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="mx-auto w-full max-w-sm">
      <CardHeader className="text-center">
        <p className="text-text-secondary text-sm font-medium">{eyebrow}</p>
        <CardTitle className="font-display text-2xl">
          <h1 className="text-balance">{title}</h1>
        </CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function CreatePinForm({ token, signedInAs }: { token: string; signedInAs: string | null }) {
  const [pin, setPin] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (pin.length < 4) return setError('O PIN tem quatro números.');
    if (isEasyPin(pin)) return setError('Escolha um PIN menos óbvio que esse.');
    if (pin !== confirmation) return setError('Os dois PINs não são iguais.');

    setBusy(true);
    setError(null);
    const result = await sendTeamAccess<{ destination: string }>('/api/auth/convite', 'PUT', {
      token,
      pin,
    });
    if (!result.ok) {
      setBusy(false);
      return setError(result.message);
    }
    // Troca a página inteira: o link usado sai do histórico e nada do acesso anterior sobra na tela.
    window.location.replace(result.data.destination);
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {signedInAs ? (
        <p className="bg-warning-light text-text-primary rounded-lg p-3 text-sm">
          Este aparelho está com o acesso de {signedInAs}. Ao continuar, esse acesso sai daqui.
        </p>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor="new-pin">Crie seu PIN</Label>
        <PinInput
          id="new-pin"
          value={pin}
          readOnly={busy}
          onChange={(value) => {
            setPin(value);
            setError(null);
          }}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirm-pin">Digite de novo</Label>
        <PinInput
          id="confirm-pin"
          value={confirmation}
          readOnly={busy}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'new-pin-error' : 'new-pin-hint'}
          onChange={(value) => {
            setConfirmation(value);
            setError(null);
          }}
        />
      </div>
      {error ? (
        <p id="new-pin-error" role="alert" className="text-error text-sm">
          {error}
        </p>
      ) : (
        <p id="new-pin-hint" className="text-text-secondary text-sm">
          O PIN só funciona neste aparelho. Não conte para ninguém.
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={busy} aria-busy={busy}>
        {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        {busy ? 'Entrando…' : 'Criar PIN e entrar'}
      </Button>
    </form>
  );
}
