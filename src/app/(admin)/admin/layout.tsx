import '@/app/panel.css';
import { LogOut } from 'lucide-react';
import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';

import { LogoutForm } from '@/components/shared/logout-form';
import { PratocaLogo } from '@/components/brand/pratoca-logo';
import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { merchantMetadata } from '@/lib/brand/merchant-metadata';
import { AdminNavigation } from '@/components/admin/admin-navigation';
import { InstallAppButton } from '@/components/pwa/install-app-button';
import { PANEL_APPS, panelAppMetadata } from '@/lib/pwa/manifest';
import { requireSuperAdmin } from '@/server/auth';
import { AuthenticationError } from '@/server/errors';
import { countInvoicesToReview } from '@/server/services/admin-billing.service';
import { areStoreNotificationsEnabled } from '@/server/services/store-notification.service';

export const metadata: Metadata = {
  ...merchantMetadata('Administração geral', `${MERCHANT_BRAND_NAME} Admin`),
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

  const announcements = areStoreNotificationsEnabled();

  return (
    <div className="bg-surface-secondary min-h-screen">
      <header className="border-border bg-surface border-b px-4 py-3">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <Link
              href="/admin"
              className="text-text-primary flex min-h-11 items-center gap-2 font-bold"
            >
              <PratocaLogo className="h-7" />
              Admin
            </Link>
            <AdminNavigation toReview={toReview} announcements={announcements} />
          </div>
          <div className="flex items-center gap-4">
            <InstallAppButton appName="Admin" compact className="hidden sm:inline-flex" />
            <span className="text-text-secondary hidden text-sm xl:inline">{session.name}</span>
            <LogoutForm>
              <button
                type="submit"
                className="text-text-secondary hover:bg-surface-secondary hover:text-text-primary flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sair
              </button>
            </LogoutForm>
          </div>
        </div>
        <AdminNavigation mobile toReview={toReview} announcements={announcements} />
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </div>
  );
}
