import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

import { CreateTenantForm } from '@/components/admin/tenant-provisioning-forms';
import { requireSuperAdmin } from '@/server/auth';

export const metadata = { title: 'Novo estabelecimento' };

export default async function NewTenantPage() {
  await requireSuperAdmin();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        href="/admin/tenants"
        className="text-text-secondary hover:text-brand-600 inline-flex min-h-11 items-center gap-1 text-sm"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Voltar para estabelecimentos
      </Link>
      <header>
        <p className="text-brand-600 text-sm font-medium">Administração geral</p>
        <h1 className="text-text-primary text-2xl font-bold text-balance">Novo estabelecimento</h1>
        <p className="text-text-secondary mt-1 text-sm text-pretty">
          Cria o estabelecimento ativo, a conta do proprietário e a primeira loja de uma vez. Tudo
          fica registrado na auditoria.
        </p>
      </header>
      <CreateTenantForm />
    </div>
  );
}
