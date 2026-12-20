import { cookies } from 'next/headers';

import { CUSTOMER_SEARCH_COOKIE } from '@/features/customers/search-cookie';
import { errorToResponse } from '@/server/errors';
import {
  exportCustomersCsvRows,
  parseCustomerListFilters,
} from '@/server/services/customers-v1.service';

export const dynamic = 'force-dynamic';

// Nomes vêm dos clientes. Planilhas executam células que começam com estes
// caracteres como fórmula; o apóstrofo as mantém como texto.
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function csvCell(value: unknown) {
  const raw = value == null ? '' : String(value);
  const text = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  return `"${text.replaceAll('"', '""')}"`;
}

function reais(cents: number) {
  return (cents / 100).toFixed(2).replace('.', ',');
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const params = Object.fromEntries(url.searchParams.entries());
  let result: Awaited<ReturnType<typeof exportCustomersCsvRows>>;
  try {
    // A busca digitada fica num cookie curto, nunca na URL (telefone fora de logs).
    const search = params.busca
      ? ((await cookies()).get(CUSTOMER_SEARCH_COOKIE)?.value ?? '')
      : '';
    result = await exportCustomersCsvRows({
      search,
      segment: params.segment,
      sort: params.sort,
      filters: parseCustomerListFilters(params),
    });
  } catch (error) {
    return errorToResponse(error);
  }
  const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: result.timeZone });
  const header = [
    'nome',
    'telefone',
    'pedidos_concluidos',
    'total_gasto_reais',
    'pedido_medio_reais',
    'ultimo_pedido',
    'grupo',
  ];
  const rows = result.rows.map((row) => [
    row.name,
    row.phone,
    row.completedOrders,
    reais(row.totalSpent),
    reais(row.averageTicket),
    row.lastOrderAt ? date.format(row.lastOrderAt) : '',
    row.segment,
  ]);
  // Separador ";" porque o Excel em português usa a vírgula como decimal.
  const csv = `\uFEFF${[header, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n')}`;
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="clientes-${new Date().toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'X-Total-Count': String(result.total),
      'X-Exported-Count': String(result.rows.length),
    },
  });
}
