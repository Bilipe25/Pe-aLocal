'use client';

import { Loader2 } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { PinInput } from '@/features/team/components/pin-input';
import { sendTeamAccess } from '@/features/team/team-access-client';
import { useNavigationTransition } from '@/lib/navigation/use-navigation-transition';

export function PinLoginForm({ redirectTo }: { redirectTo: string | null }) {
  const { navigate, isNavigating } = useNavigationTransition();
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = submitting || isNavigating;

  async function submit(value: string) {
    setSubmitting(true);
    setError(null);
    const result = await sendTeamAccess<{ destination: string }>('/api/auth/pin', 'POST', {
      pin: value,
      redirect: redirectTo,
    });
    setSubmitting(false);
    if (!result.ok) {
      setPin('');
      setError(result.message);
      return;
    }
    navigate(result.data.destination, { refresh: true });
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (pin.length === 4 && !busy) void submit(pin);
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="pin">PIN</Label>
        <PinInput
          id="pin"
          value={pin}
          autoFocus
          readOnly={busy}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'pin-error' : undefined}
          onChange={(value) => {
            setPin(value);
            if (value.length === 4 && !busy) void submit(value);
          }}
        />
        {error ? (
          <p id="pin-error" role="alert" className="text-error text-sm">
            {error}
          </p>
        ) : null}
      </div>
      <Button
        type="submit"
        size="lg"
        className="w-full"
        disabled={busy || pin.length < 4}
        aria-busy={busy}
      >
        {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        {busy ? 'Entrando…' : 'Entrar'}
      </Button>
    </form>
  );
}
