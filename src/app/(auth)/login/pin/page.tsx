import Link from 'next/link';
import { redirect } from 'next/navigation';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  resolvePostLoginDestination,
  validateCurrentSession,
} from '@/server/services/auth.service';
import { getPinDeviceState } from '@/server/services/team-pin.service';
import { PinLoginForm } from './pin-login-form';

export const metadata = { title: 'Entrar com PIN', robots: { index: false } };

export default async function PinLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string | string[] }>;
}) {
  const requested = (await searchParams).redirect;
  const requestedRedirect = typeof requested === 'string' ? requested : null;
  const [session, device] = await Promise.all([validateCurrentSession(), getPinDeviceState()]);
  if (session) redirect(resolvePostLoginDestination(session, requestedRedirect));

  const firstName = device?.name.trim().split(/\s+/)[0];
  const problem =
    device === null
      ? 'Este aparelho não está mais liberado. Peça um novo link a quem cuida da loja.'
      : device.problem;

  return (
    <Card className="mx-auto w-full max-w-sm">
      <CardHeader className="text-center">
        <p className="text-text-secondary text-sm font-medium">
          {device?.teamName ?? 'Acesso da equipe'}
        </p>
        <CardTitle className="font-display text-2xl">
          <h1 className="text-balance">{firstName ? `Oi, ${firstName}` : 'Entrar com PIN'}</h1>
        </CardTitle>
        {problem ? null : <CardDescription>Digite seu PIN para entrar.</CardDescription>}
      </CardHeader>
      <CardContent>
        {problem ? (
          <p
            role="alert"
            className="bg-warning-light text-text-primary rounded-lg p-3 text-center text-sm"
          >
            {problem}
          </p>
        ) : (
          <PinLoginForm redirectTo={requestedRedirect} />
        )}
        <Link
          href="/login?com=email"
          className="text-text-secondary hover:text-text-primary mt-4 flex min-h-11 items-center justify-center text-sm underline-offset-4 hover:underline"
        >
          Entrar com e-mail e senha
        </Link>
      </CardContent>
    </Card>
  );
}
