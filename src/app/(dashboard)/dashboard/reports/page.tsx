import { redirect } from 'next/navigation';

import { requireAdvancedReportsContext } from '@/features/reports/access';
import { AiAssistantLauncher } from '@/features/ai/components/ai-assistant-launcher';
import { parseReportsPeriod } from '@/features/reports/period-url';
import { ReportsDashboard } from '@/features/reports/components/reports-dashboard';
import { AuthorizationError, TenantAccessError } from '@/server/errors';
import { hasTenantPermission, Permission } from '@/server/permissions';
import { isAiAvailable } from '@/server/services/ai-assistant.service';
import { getAdvancedReports } from '@/server/services/reports.service';
import { FeatureNotIncluded } from '@/components/dashboard/feature-not-included';
import { isActiveStoreFeatureIncluded } from '@/server/services/store-feature-gate';

export const metadata = {
  title: 'Relatórios',
  description: 'Vendas, produtos mais vendidos e o que fazer na sua loja.',
};

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await isActiveStoreFeatureIncluded('advancedReports'))) {
    return <FeatureNotIncluded feature="advancedReports" />;
  }
  let context;
  let reportsContext;
  try {
    ({ context, reportsContext } = await requireAdvancedReportsContext());
  } catch (error) {
    if (error instanceof TenantAccessError) redirect('/dashboard/stores');
    if (error instanceof AuthorizationError) redirect('/dashboard');
    throw error;
  }

  const initialData = await getAdvancedReports(
    reportsContext,
    parseReportsPeriod(await searchParams),
  );
  const canAsk =
    isAiAvailable() && hasTenantPermission(context.session, Permission.VIEW_BASIC_REPORTS);
  return (
    <ReportsDashboard
      initialData={initialData}
      assistant={canAsk ? <AiAssistantLauncher storeId={context.store.id} inHeader /> : null}
    />
  );
}
