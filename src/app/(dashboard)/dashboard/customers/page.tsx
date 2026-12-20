import {
  ArrowDownUp,
  Download,
  MessageCircle,
  RotateCcw,
  Search,
  SlidersHorizontal,
  UserRoundSearch,
  UsersRound,
} from 'lucide-react';
import { cookies } from 'next/headers';
import Link from 'next/link';

import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CUSTOMER_RELATIONSHIP_LABELS } from '@/domain/customers/relationship';
import { formatCurrency } from '@/lib/utils';
import {
  hasCustomerListFilters,
  listCustomersV1,
  parseCustomerListFilters,
} from '@/server/services/customers-v1.service';
import { missYouMessage, missYouWhatsappHref } from '@/domain/customers/miss-you-message';
import { normalizePhone } from '@/lib/brazil';
import { getStorefrontUrl } from '@/lib/storefront/urls';
import { searchCustomersAction } from '@/features/customers/actions';
import { CUSTOMER_SEARCH_COOKIE } from '@/features/customers/search-cookie';
import { FeatureNotIncluded } from '@/components/dashboard/feature-not-included';
import { CustomersRestricted } from '@/features/customers/components/customers-restricted';
import { AuthorizationError } from '@/server/errors';
import { isActiveStoreCustomerListIncluded } from '@/server/services/store-feature-gate';

export const metadata = { title: 'Clientes' };

const legacyLabels = {
  NEW: 'Novo',
  RECURRING: 'Recorrente',
  LAPSED: 'Faz tempo que não pede',
} as const;

const FILTER_KEYS = ['periodo', 'bairro', 'pagamento', 'ticket', 'produto'] as const;
type FilterParams = Partial<Record<(typeof FILTER_KEYS)[number], string>>;

const paymentLabels = {
  PIX: 'Pix',
  CASH: 'Dinheiro',
  CARD_ON_DELIVERY: 'Cartão na entrega',
  CARD_IN_PERSON: 'Cartão no balcão',
} as const;

function queryHref(
  input: {
    search?: string;
    segment?: string;
    sort?: string;
    page?: number;
    filters?: FilterParams;
  },
  base = '/dashboard/customers',
) {
  const params = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const value = input.filters?.[key];
    if (value) params.set(key, value);
  }
  if (input.search) params.set('busca', '1');
  if (input.segment && input.segment !== 'ALL') params.set('segment', input.segment);
  if (input.sort && input.sort !== 'RECENT') params.set('sort', input.sort);
  if (input.page && input.page > 1) params.set('page', String(input.page));
  const query = params.toString();
  return `${base}${query ? `?${query}` : ''}`;
}

function lastOrderCopy(days: number | null) {
  if (days == null) return 'Sem pedido concluído';
  if (days === 0) return 'Último pedido hoje';
  if (days === 1) return 'Último pedido ontem';
  return `Último pedido há ${days} dias`;
}

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<
    { busca?: string; page?: string; segment?: string; sort?: string } & FilterParams
  >;
}) {
  if (!(await isActiveStoreCustomerListIncluded())) {
    return <FeatureNotIncluded feature="advancedReports" />;
  }
  const params = await searchParams;
  // O texto buscado vem de um cookie curto, nunca da URL (telefone fora do histórico).
  const cookieSearch = params.busca
    ? (await cookies()).get(CUSTOMER_SEARCH_COOKIE)?.value
    : undefined;
  const query = { ...params, search: cookieSearch };
  const filterParams: FilterParams = Object.fromEntries(
    FILTER_KEYS.flatMap((key) => (params[key] ? [[key, params[key]!.slice(0, 80)]] : [])),
  );
  const filters = parseCustomerListFilters(filterParams);
  const filtersActive = hasCustomerListFilters(filters);
  const parsedPage = Number(query.page ?? '1');
  const page = Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  let result;
  try {
    result = await listCustomersV1({
      search: query.search,
      page,
      segment: query.segment,
      sort: query.sort,
      filters,
    });
  } catch (error) {
    if (error instanceof AuthorizationError) return <CustomersRestricted />;
    throw error;
  }
  const relationshipShortcuts = [
    { key: 'NEW', label: 'Novos', value: result.summary.new },
    { key: 'FREQUENT', label: 'Frequentes', value: result.summary.frequent },
    { key: 'COOLING', label: 'Estão sumindo', value: result.summary.cooling },
    { key: 'INACTIVE', label: 'Não pedem há tempo', value: result.summary.inactive },
    { key: 'RECOVERED', label: 'Voltaram', value: result.summary.recovered },
  ] as const;
  const legacySummaries = [
    { label: 'Clientes', value: result.summary.total },
    { label: 'Recorrentes', value: result.summary.recurring },
    ...(result.v2Enabled
      ? [{ label: 'Voltaram este mês', value: result.summary.returnedThisMonth }]
      : []),
    { label: 'Sem pedir há 60+ dias', value: result.summary.lapsed },
  ];

  return (
    <div>
      <PageHeader
        title="Clientes"
        description={
          result.relationshipEnabled
            ? `Veja quem chegou, quem volta e quem precisa de atenção em ${result.store.name}.`
            : `Quem compra e volta em ${result.store.name}.`
        }
      />

      {result.relationshipEnabled && result.summary.cooling + result.summary.inactive > 0 ? (
        <section className="bg-surface-tertiary border-border mb-5 flex flex-col gap-4 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <UserRoundSearch className="text-brand-600 mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="font-semibold">
                {result.summary.cooling + result.summary.inactive}{' '}
                {result.summary.cooling + result.summary.inactive === 1
                  ? 'cliente está'
                  : 'clientes estão'}{' '}
                há mais tempo sem voltar
              </h2>
              <p className="text-text-secondary mt-1 text-sm">
                A classificação considera o ritmo de pedidos de cada pessoa, sem adivinhações.
              </p>
            </div>
          </div>
          {result.loyaltyEnabled ? (
            <Button asChild className="shrink-0">
              <Link href="/dashboard/customers/return">
                <RotateCcw aria-hidden="true" />
                Trazer de volta
              </Link>
            </Button>
          ) : null}
        </section>
      ) : null}

      <form className="flex max-w-3xl flex-col gap-2 sm:flex-row" action={searchCustomersAction}>
        <label className="relative flex-1">
          <span className="sr-only">Buscar por nome ou telefone</span>
          <Search
            className="text-text-muted pointer-events-none absolute top-3.5 left-3 h-4 w-4"
            aria-hidden="true"
          />
          <Input
            name="search"
            defaultValue={query.search ?? ''}
            className="pl-10"
            placeholder="Buscar cliente"
            maxLength={80}
          />
        </label>
        {FILTER_KEYS.map((key) =>
          filterParams[key] ? (
            <input key={key} type="hidden" name={key} value={filterParams[key]} />
          ) : null,
        )}
        <label className="relative sm:w-52">
          <span className="sr-only">Ordenar clientes</span>
          <ArrowDownUp
            className="text-text-muted pointer-events-none absolute top-3.5 left-3 size-4"
            aria-hidden="true"
          />
          <select
            name="sort"
            defaultValue={result.sort}
            className="border-border bg-surface focus-visible:ring-brand-500 h-11 w-full rounded-lg border py-2 pr-3 pl-10 text-sm focus-visible:ring-2 focus-visible:outline-none"
          >
            <option value="RECENT">Mais recentes</option>
            <option value="SPENT">Maior gasto</option>
            {result.relationshipEnabled ? (
              <>
                <option value="FREQUENT">Mais frequentes</option>
                <option value="ATTENTION">Precisam de atenção</option>
              </>
            ) : null}
          </select>
        </label>
        {result.relationshipEnabled && result.segment !== 'ALL' ? (
          <input type="hidden" name="segment" value={result.segment} />
        ) : null}
        <Button type="submit" variant="outline">
          Buscar
        </Button>
      </form>

      <details className="border-border mt-3 max-w-3xl rounded-xl border" open={filtersActive}>
        <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-4 py-2 text-sm font-semibold">
          <SlidersHorizontal className="size-4" aria-hidden="true" />
          Filtros{filtersActive ? ' (ativos)' : ''}
        </summary>
        <form className="grid gap-3 px-4 pb-4 sm:grid-cols-2" action="/dashboard/customers">
          {query.search ? <input type="hidden" name="busca" value="1" /> : null}
          {result.segment !== 'ALL' ? (
            <input type="hidden" name="segment" value={result.segment} />
          ) : null}
          {result.sort !== 'RECENT' ? (
            <input type="hidden" name="sort" value={result.sort} />
          ) : null}
          <label className="grid gap-1 text-sm">
            Último pedido
            <select
              name="periodo"
              defaultValue={filterParams.periodo ?? ''}
              className="border-border bg-surface h-11 rounded-lg border px-3"
            >
              <option value="">Qualquer data</option>
              <option value="7">Últimos 7 dias</option>
              <option value="30">Últimos 30 dias</option>
              <option value="90">Últimos 90 dias</option>
              <option value="180">Últimos 6 meses</option>
              <option value="365">Último ano</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Forma de pagamento
            <select
              name="pagamento"
              defaultValue={filterParams.pagamento ?? ''}
              className="border-border bg-surface h-11 rounded-lg border px-3"
            >
              <option value="">Qualquer forma</option>
              {Object.entries(paymentLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Bairro
            <Input name="bairro" defaultValue={filterParams.bairro ?? ''} maxLength={80} />
          </label>
          <label className="grid gap-1 text-sm">
            Comprou o produto
            <Input
              name="produto"
              defaultValue={filterParams.produto ?? ''}
              maxLength={80}
              placeholder="Ex.: X-Bacon"
            />
          </label>
          <label className="grid gap-1 text-sm">
            Pedido médio a partir de (R$)
            <Input
              name="ticket"
              inputMode="decimal"
              defaultValue={filterParams.ticket ?? ''}
              maxLength={10}
              placeholder="Ex.: 50"
            />
          </label>
          <div className="flex items-end gap-2">
            <Button type="submit">Aplicar filtros</Button>
            {filtersActive ? (
              <Button asChild variant="ghost">
                <Link
                  href={queryHref({
                    search: query.search,
                    segment: result.segment,
                    sort: result.sort,
                  })}
                >
                  Limpar
                </Link>
              </Button>
            ) : null}
          </div>
        </form>
      </details>

      <div className="mt-3 flex max-w-3xl justify-end">
        <Button asChild variant="ghost" size="sm">
          <a
            href={queryHref(
              {
                search: query.search,
                segment: result.segment,
                sort: result.sort,
                filters: filterParams,
              },
              '/dashboard/customers/exportar',
            )}
            download
          >
            <Download aria-hidden="true" />
            Exportar lista (CSV)
          </a>
        </Button>
      </div>

      {result.relationshipEnabled ? (
        <nav className="mt-5 grid grid-cols-2 gap-2 lg:grid-cols-5" aria-label="Grupos de clientes">
          {relationshipShortcuts.map((shortcut) => {
            const active = result.segment === shortcut.key;
            return (
              <Link
                key={shortcut.key}
                href={queryHref({
                  search: query.search,
                  segment: active ? 'ALL' : shortcut.key,
                  sort: result.sort,
                  filters: filterParams,
                })}
                aria-current={active ? 'page' : undefined}
                className={`focus-visible:ring-brand-500 flex min-h-16 items-center justify-between gap-3 rounded-xl border px-3 py-2 focus-visible:ring-2 focus-visible:outline-none ${
                  active
                    ? 'border-brand-500 bg-surface-tertiary text-text-primary'
                    : 'border-border bg-surface hover:bg-surface-secondary'
                }`}
              >
                <span className="text-sm font-medium">{shortcut.label}</span>
                <strong className="font-mono text-lg">{shortcut.value}</strong>
              </Link>
            );
          })}
        </nav>
      ) : (
        <dl
          className={`border-border mt-5 grid divide-x rounded-xl border ${legacySummaries.length === 4 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}
        >
          {legacySummaries.map((summary) => (
            <div key={summary.label} className="p-4">
              <dt className="text-text-secondary text-xs">{summary.label}</dt>
              <dd className="mt-1 font-mono text-xl font-bold">{summary.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {result.items.length ? (
        <ul className="border-border bg-surface mt-6 divide-y rounded-xl border">
          {result.items.map((customer) => (
            <li key={customer.id} className="relative">
              <Link
                href={`/dashboard/customers/${customer.id}`}
                className="hover:bg-surface-secondary focus-visible:ring-brand-500 grid min-h-20 gap-3 p-4 focus-visible:ring-2 focus-visible:outline-none sm:grid-cols-[minmax(0,1fr)_10rem_10rem] sm:items-center"
              >
                <div className="min-w-0">
                  <span className="block truncate font-semibold">{customer.name}</span>
                  {customer.classification ? (
                    <span className="text-text-secondary mt-1 block text-sm">
                      {customer.classification === 'LAPSED'
                        ? legacyLabels.LAPSED
                        : result.relationshipEnabled
                          ? CUSTOMER_RELATIONSHIP_LABELS[customer.classification]
                          : legacyLabels[customer.classification as keyof typeof legacyLabels]}
                    </span>
                  ) : null}
                </div>
                <span className="text-text-secondary text-sm">
                  <strong className="text-text-primary block font-mono">
                    {customer.completedOrders}
                  </strong>
                  {customer.completedOrders === 1 ? 'pedido concluído' : 'pedidos concluídos'}
                </span>
                <span className="text-text-secondary text-sm">
                  <strong className="text-text-primary block font-medium">
                    {result.relationshipEnabled
                      ? lastOrderCopy(customer.lastOrderDaysAgo)
                      : customer.lastOrderAt
                        ? new Intl.DateTimeFormat('pt-BR').format(customer.lastOrderAt)
                        : '—'}
                  </strong>
                  {result.relationshipEnabled
                    ? `Já pediu ${formatCurrency(customer.totalSpent)}`
                    : 'última compra'}
                </span>
              </Link>
              {customer.classification === 'COOLING' ||
              customer.classification === 'INACTIVE' ||
              customer.classification === 'LAPSED' ? (
                <div className="px-4 pb-3 sm:-mt-2">
                  <a
                    href={missYouWhatsappHref(
                      normalizePhone(customer.phone),
                      missYouMessage({
                        customerName: customer.name,
                        storeName: result.store.name,
                        menuUrl: getStorefrontUrl(result.store.slug),
                      }),
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-brand-700 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold underline-offset-4 hover:underline"
                    aria-label={`Mandar “Sentimos sua falta” para ${customer.name} no WhatsApp`}
                  >
                    <MessageCircle className="size-4" aria-hidden="true" />
                    Mandar “Sentimos sua falta”
                  </a>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <div className="border-border mt-6 rounded-xl border p-8 text-center">
          <UsersRound className="text-text-muted mx-auto" aria-hidden="true" />
          <h2 className="mt-3 font-bold">Nenhum cliente encontrado</h2>
          <p className="text-text-secondary mt-1 text-sm">
            {filtersActive
              ? 'Nenhum cliente com estes filtros. Afrouxe ou limpe os filtros.'
              : result.relationshipEnabled && result.segment !== 'ALL'
                ? 'Este grupo está vazio agora. Escolha outro grupo ou limpe a busca.'
                : 'Tente o início do nome ou o telefone completo.'}
          </p>
        </div>
      )}

      <nav className="mt-4 flex justify-between" aria-label="Paginação de clientes">
        {page > 1 ? (
          <Button asChild variant="outline">
            <Link
              href={queryHref({
                search: query.search,
                segment: result.segment,
                sort: result.sort,
                page: page - 1,
                filters: filterParams,
              })}
            >
              Anterior
            </Link>
          </Button>
        ) : (
          <span />
        )}
        {page * 25 < result.total ? (
          <Button asChild variant="outline">
            <Link
              href={queryHref({
                search: query.search,
                segment: result.segment,
                sort: result.sort,
                page: page + 1,
                filters: filterParams,
              })}
            >
              Próxima
            </Link>
          </Button>
        ) : null}
      </nav>
    </div>
  );
}
