import { reportsPeriodInputSchema } from '@/features/reports/schemas';
import type { ReportsPeriodInput } from '@/types/reports';

const PRESETS = {
  hoje: 'TODAY',
  ontem: 'YESTERDAY',
  '7-dias': 'LAST_7_DAYS',
  mes: 'THIS_MONTH',
} as const;

export const DEFAULT_REPORTS_PERIOD: ReportsPeriodInput = { preset: 'LAST_7_DAYS' };

/** O período escolhido fica no endereço: atualizar a página ou voltar a ela não o perde. */
export function reportsPeriodQuery(input: ReportsPeriodInput): string {
  if (input.preset === 'CUSTOM') return `?de=${input.startLocalDate}&ate=${input.endLocalDate}`;
  const slug = Object.entries(PRESETS).find(([, preset]) => preset === input.preset)?.[0];
  return slug ? `?periodo=${slug}` : '';
}

/** Endereço sem período, ou com um inválido, abre no padrão. */
export function parseReportsPeriod(
  params: Record<string, string | string[] | undefined>,
): ReportsPeriodInput {
  const { periodo, de, ate } = params;
  if (typeof periodo === 'string' && Object.hasOwn(PRESETS, periodo)) {
    return { preset: PRESETS[periodo as keyof typeof PRESETS] };
  }
  const custom = reportsPeriodInputSchema.safeParse({
    preset: 'CUSTOM',
    startLocalDate: de,
    endLocalDate: ate,
  });
  return custom.success ? custom.data : DEFAULT_REPORTS_PERIOD;
}
