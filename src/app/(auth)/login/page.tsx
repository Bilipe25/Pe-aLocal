import Link from 'next/link';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  resolvePostLoginDestination,
  validateCurrentSession,
} from '@/server/services/auth.service';
import { hasPinDevice } from '@/server/services/team-pin.service';
import { LoginForm } from './login-form';

export const metadata = {
  title: 'Entrar',
  description: `Acesso ao painel dos estabelecimentos no ${MERCHANT_BRAND_NAME}.`,
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string | string[]; com?: string | string[] }>;
}) {
  const { redirect: requestedRedirect, com } = await searchParams;
  const session = await validateCurrentSession();
  if (session) {
    redirect(
      resolvePostLoginDestination(
        session,
        typeof requestedRedirect === 'string' ? requestedRedirect : null,
      ),
    );
  }

  const hasPin = await hasPinDevice();
  // Aparelho de quem usa PIN abre direto nele; `com=email` é a volta para esta tela.
  if (hasPin && com !== 'email') {
    redirect(
      typeof requestedRedirect === 'string'
        ? `/login/pin?redirect=${encodeURIComponent(requestedRedirect)}`
        : '/login/pin',
    );
  }

  return (
    <div className="mx-auto w-full max-w-sm space-y-6">
      <Card>
        <CardHeader className="text-center">
          <p className="text-text-secondary text-sm font-medium">Acesso para estabelecimentos</p>
          <CardTitle className="font-display text-2xl">
            <h1 className="text-balance">Entrar no painel</h1>
          </CardTitle>
          <CardDescription>Use o e-mail cadastrado pela sua loja.</CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense
            fallback={
              <div role="status" aria-live="polite" className="space-y-4">
                <span className="sr-only">Carregando formulário de acesso...</span>
                <div
                  aria-hidden="true"
                  className="bg-surface-secondary h-48 animate-pulse rounded-lg"
                />
              </div>
            }
          >
            <LoginForm
              demoCredentials={
                process.env.NODE_ENV === 'development'
                  ? { email: 'dono@demo.com', password: 'SenhaDemo123!' }
                  : undefined
              }
            />
          </Suspense>
          {hasPin ? (
            <Link
              className="text-brand-700 mt-2 flex min-h-11 items-center justify-center text-sm underline-offset-4 hover:underline"
              href="/login/pin"
            >
              Entrar com PIN
            </Link>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
