import '@/app/panel.css';
import { LogOut, ShieldCheck } from 'lucide-react';
import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';

import { AdminNavigation } from '@/components/admin/admin-navigation';
import { InstallAppButton } from '@/components/pwa/install-app-button';
import { PANEL_APPS, panelAppMetadata } from '@/lib/pwa/manifest';
import { requireSuperAdmin } from '@/server/auth';
import { AuthenticationError } from '@/server/errors';
import { countInvoicesToReview } from '@/server/services/admin-billing.service';

export const metadata: Metadata = {
  title: { default: 'Administração geral', template: '%s | PedidoLocal Admin' },
  ...panelAppMetadata('admin'),
};

export const viewport: Viewport = {
  themeColor: PANEL_APPS.admin.themeColor,
};

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await connection();

  let session;
  try {
    session = await requireSuperAdmin();
  } catch (error) {
    if (error instanceof AuthenticationError) redirect('/login?redirect=/admin');
    redirect('/access-denied');
  }
  // Uma falha no contador não pode derrubar o painel inteiro.
  const toReview = await countInvoicesToReview().catch(() => 0);

  return (
    <div className="bg-surface-secondary min-h-screen">
      <header className="border-border bg-surface border-b px-4 py-3">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <Link
              href="/admin"
              className="text-text-primary flex min-h-11 items-center gap-2 font-bold"
            >
              <ShieldCheck className="text-brand-600 h-5 w-5" aria-hidden="true" />
              PedidoLocal Admin
            </Link>
            <AdminNavigation toReview={toReview} />
          </div>
          <div className="flex items-center gap-4">
            <InstallAppButton appName="Admin" compact className="hidden sm:inline-flex" />
            <span className="text-text-secondary hidden text-sm xl:inline">{session.name}</span>
            <form action="/api/auth/logout" method="POST">
              <button
                type="submit"
                className="text-text-secondary hover:bg-surface-secondary hover:text-text-primary flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sair
              </button>
            </form>
          </div>
        </div>
        <AdminNavigation mobile toReview={toReview} />
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </div>
  );
}
