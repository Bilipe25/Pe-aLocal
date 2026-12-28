import { LoyaltyPanel } from '@/features/loyalty/components/loyalty-panel';
import { loadStorePageData } from '@/features/stores/page-access';
import { requirePermission } from '@/server/auth';
import { Permission } from '@/server/permissions';
import {
  getLoyaltyDashboard,
  getOutstandingLoyaltyRewardsSummary,
} from '@/server/services/loyalty.service';
import { getActiveStoreContext } from '@/server/services/store-context.service';
import { FeatureNotIncluded } from '@/components/dashboard/feature-not-included';
import { isActiveStoreFeatureIncluded } from '@/server/services/store-feature-gate';

export const metadata = { title: 'Fidelidade' };

/** Prêmios já ganhos continuam valendo depois que a Fidelidade sai do plano. */
async function outstandingRewardsNote() {
  const context = await getActiveStoreContext();
  if (!context) return null;
  const summary = await getOutstandingLoyaltyRewardsSummary(
    context.session.tenantId,
    context.store.id,
  );
  if (summary.count === 0) return null;
  const plural = summary.count === 1 ? 'prêmio ainda vale' : 'prêmios ainda valem';
  const until =
    summary.withoutExpiry > 0
      ? 'até serem usados (há prêmio sem prazo de validade)'
      : summary.lastExpiresAt
        ? `até serem usados ou vencerem; o último vence em ${summary.lastExpiresAt.toLocaleDateString('pt-BR', { timeZone: context.store.timeZone ?? 'America/Sao_Paulo' })}`
        : 'até serem usados';
  return `${summary.count} ${plural} para os clientes, ${until}. Eles podem usar no checkout normalmente.`;
}

export default async function LoyaltyPage() {
  await loadStorePageData(() => requirePermission(Permission.VIEW_LOYALTY));
  if (!(await isActiveStoreFeatureIncluded('loyalty'))) {
    return <FeatureNotIncluded feature="loyalty" note={await outstandingRewardsNote()} />;
  }
  const result = await getLoyaltyDashboard();
  return (
    <LoyaltyPanel
      program={result.program}
      canEdit={result.canEdit}
      advancedEnabled={result.advancedEnabled}
      products={result.products}
      posEnabled={result.posEnabled}
      tableOrdersEnabled={result.tableOrdersEnabled}
      averageOrderValue={result.averageOrderValue}
      metrics={result.metrics}
    />
  );
}
