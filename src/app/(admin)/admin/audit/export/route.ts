import { errorToResponse } from '@/server/errors';
import { getAdminAuditExportData } from '@/server/services/admin.service';

// Nomes de loja, e-mails e metadados vêm dos lojistas. Planilhas executam
// células que começam com estes caracteres como fórmula; o apóstrofo as
// mantém como texto.
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function csvCell(value: unknown) {
  const raw = value == null ? '' : String(value);
  const text = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  return `"${text.replaceAll('"', '""')}"`;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  let result: Awaited<ReturnType<typeof getAdminAuditExportData>>;
  try {
    result = await getAdminAuditExportData({
      query: url.searchParams.get('query') ?? undefined,
      action: url.searchParams.get('action') ?? undefined,
    });
  } catch (error) {
    return errorToResponse(error);
  }
  const { logs, total } = result;
  const header = [
    'data',
    'acao',
    'entidade',
    'entidade_id',
    'estabelecimento',
    'loja',
    'usuario',
    'metadata',
  ];
  const rows = logs.map((log) => [
    log.createdAt.toISOString(),
    log.action,
    log.entity,
    log.entityId,
    log.tenant?.name,
    log.store ? `${log.store.name} (/${log.store.slug})` : null,
    log.user?.email ?? 'Sistema',
    log.metadata ? JSON.stringify(log.metadata) : null,
  ]);
  const csv = `\uFEFF${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}`;

  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="pedidolocal-auditoria-${new Date().toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      // A exportação traz no máximo 1000 eventos; o total real acompanha o arquivo.
      'X-Total-Count': String(total),
      'X-Exported-Count': String(logs.length),
    },
  });
}
