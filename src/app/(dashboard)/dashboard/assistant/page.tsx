import { redirect } from 'next/navigation';

import { PageHeader } from '@/components/shared/page-header';
import { AssistantToday } from '@/features/ai/components/assistant-today';
import { AiStoreChat } from '@/features/ai/components/ai-store-chat';
import { AiStoreMemory } from '@/features/ai/components/ai-store-memory';
import { getDailyOrderMetricsAction } from '@/features/orders/query-actions';
import { getStoreLocalDate } from '@/lib/time/store-time';
import { hasTenantPermission, Permission } from '@/server/permissions';
import { getAiQuotaStatus, isAiAvailable } from '@/server/services/ai-assistant.service';
import { listStoreMemories } from '@/server/services/ai-memory.service';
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
  const can = (permission: Parameters<typeof hasTenantPermission>[1]) =>
    hasTenantPermission(session.tenantRole, permission);
  const [quota, memories, metrics] = available
    ? await Promise.all([
        getAiQuotaStatus({
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          timeZone: store.timeZone,
          entitlement: store.entitlement,
        }),
        listStoreMemories(session.tenantId, store.id),
        can(Permission.VIEW_ORDERS)
          ? getDailyOrderMetricsAction({
              localDate: getStoreLocalDate(new Date(), store.timeZone),
            }).then((result) => (result.success ? result.data : null))
          : Promise.resolve(null),
      ])
    : [null, [], null];

  return (
    <div className="mx-auto max-w-3xl xl:max-w-6xl">
      <PageHeader
        title="Assistente"
        description="Pergunte à sua loja: as respostas vêm dos números do seu painel."
      />
      {quota ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
          <AiStoreChat
            storeId={store.id}
            initialRemaining={quota.remaining}
            initialLimit={quota.limit}
            currentPath="/dashboard/assistant"
          />
          <div className="space-y-5">
            <AssistantToday
              metrics={metrics}
              shortcuts={{
                orders: can(Permission.VIEW_ORDERS),
                reports: Boolean(
                  can(Permission.VIEW_REPORTS) && store.entitlement?.advancedReportsEnabled,
                ),
                catalog: can(Permission.VIEW_CATALOG),
                offers: can(Permission.VIEW_OFFERS),
              }}
            />
            <AiStoreMemory
              initialItems={memories.map((item) => ({
                id: item.id,
                text: item.text,
                createdAt: item.createdAt.toISOString(),
              }))}
              canEdit={can(Permission.EDIT_STORE_GENERAL)}
            />
          </div>
        </div>
      ) : (
        <p className="border-border bg-surface text-text-secondary rounded-xl border p-4 text-sm">
          O assistente de IA não está disponível no momento.
        </p>
      )}
    </div>
  );
}
