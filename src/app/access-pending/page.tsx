import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';

import { LogoutForm } from '@/components/shared/logout-form';
import { PratocaLogo } from '@/components/brand/pratoca-logo';
import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { merchantSiteMetadata } from '@/lib/brand/merchant-metadata';
import { requireAuthenticatedUser } from '@/server/auth';
import { PlatformRole } from '@/server/permissions';
import { getAccessPendingReason, type AccessPendingReason } from '@/server/services/auth.service';

function describeReason(reason: AccessPendingReason) {
  switch (reason.kind) {
    case 'TENANT_SUSPENDED':
      return {
        title: 'Estabelecimento suspenso',
        message: `O acesso de ${reason.tenantName} ao ${MERCHANT_BRAND_NAME} está suspenso no momento, e as lojas não recebem pedidos. Para regularizar, fale com o suporte do ${MERCHANT_BRAND_NAME}.`,
      };
    case 'TENANT_PENDING':
      return {
        title: 'Cadastro em liberação',
        message: `O cadastro de ${reason.tenantName} ainda está sendo liberado pela equipe do ${MERCHANT_BRAND_NAME}. Você poderá entrar assim que a liberação terminar.`,
      };
    case 'MEMBERSHIP_INACTIVE':
      return {
        title: 'Acesso desativado',
        message: `Seu acesso à equipe de ${reason.tenantName} foi desativado. Se isso não era esperado, fale com o proprietário do estabelecimento.`,
      };
    default:
      return {
        title: 'Acesso ainda não disponível',
        message:
          'Sua conta está autenticada, mas não possui acesso ativo a um estabelecimento. Peça ao responsável pelo estabelecimento para adicionar ou reativar sua participação.',
      };
  }
}

export const metadata = merchantSiteMetadata('Acesso indisponível');

export default async function AccessPendingPage() {
  let session;
  try {
    session = await requireAuthenticatedUser();
  } catch {
    redirect('/login');
  }

  if (session.platformRole === PlatformRole.SUPER_ADMIN) {
    redirect('/admin');
  }
  if (session.tenantId && session.tenantRole) {
    redirect('/dashboard');
  }

  const { title, message } = describeReason(await getAccessPendingReason(session.userId));

  return (
    <main className="from-brand-50 via-surface to-brand-100 flex min-h-screen items-center justify-center bg-gradient-to-br p-4">
      <section className="border-border bg-surface w-full max-w-lg rounded-xl border p-8 text-center shadow-md">
        <PratocaLogo className="mx-auto mb-5 h-9" />
        <ShieldAlert className="text-warning mx-auto h-10 w-10" />
        <h1 className="text-text-primary mt-4 text-2xl font-bold">{title}</h1>
        <p className="text-text-secondary mt-3 text-sm leading-6">{message}</p>
        <p className="text-text-muted mt-2 text-xs">Conta: {session.email}</p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <Link
            href="/"
            className="border-border text-text-secondary hover:bg-surface-secondary rounded-md border px-4 py-2 text-sm"
          >
            Página inicial
          </Link>
          <LogoutForm>
            <button
              type="submit"
              className="bg-brand-500 hover:bg-brand-600 rounded-md px-4 py-2 text-sm font-medium text-white"
            >
              Sair
            </button>
          </LogoutForm>
        </div>
      </section>
    </main>
  );
}
