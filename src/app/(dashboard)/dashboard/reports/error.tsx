'use client';

import { AccessDeniedState } from '@/components/dashboard/access-denied-state';
import { ReportsErrorState } from '@/features/reports/components/reports-dashboard';
import { isAccessDenied } from '@/lib/access-denied';

export default function ReportsError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  if (isAccessDenied(error)) return <AccessDeniedState reset={reset} />;
  return <ReportsErrorState onRetry={reset} />;
}
