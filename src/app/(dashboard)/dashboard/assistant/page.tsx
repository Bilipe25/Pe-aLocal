import { redirect } from 'next/navigation';

import { PageHeader } from '@/components/shared/page-header';
import { AiStoreChat } from '@/features/ai/components/ai-store-chat';
import { hasTenantPermission, Permission } from '@/server/permissions';
import { getAiQuotaStatus, isAiAvailable } from '@/server/services/ai-assistant.service';
import { getActiveStoreContext } from '@/server/services/store-context.service';

export const metadata = {
  title: 'Assistente',
  description: 'Pergunte à sua loja sobre vendas, produtos e cardápio.',
};

export default async function AssistantPage() {
  const activeStore = await getActiveStoreContext();
  if (!activeStore) redirect('/dashboard/stores');
  const { session, store } = activeStore;
  if (!hasTenantPermission(session.tenantRole, Permission.VIEW_BASIC_REPORTS)) {
    redirect('/dashboard');
  }

  const available = isAiAvailable();
  const quota = available
    ? await getAiQuotaStatus({
        tenantId: session.tenantId,
        storeId: store.id,
        userId: session.userId,
        timeZone: store.timeZone,
        entitlement: store.entitlement,
      })
    : null;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Assistente"
        description="Pergunte à sua loja: as respostas vêm dos números do seu painel."
      />
      {quota ? (
        <AiStoreChat
          storeId={store.id}
          initialRemaining={quota.remaining}
          initialLimit={quota.limit}
          currentPath="/dashboard/assistant"
        />
      ) : (
        <p className="border-border bg-surface text-text-secondary rounded-xl border p-4 text-sm">
          O assistente de IA não está disponível no momento.
        </p>
      )}
    </div>
  );
}
