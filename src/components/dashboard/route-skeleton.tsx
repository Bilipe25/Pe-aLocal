'use client';

import { usePathname } from 'next/navigation';
import { MoreMenu } from '@/components/dashboard/more-menu';
import { OverviewSkeleton } from '@/components/dashboard/overview-skeleton';
import { cn } from '@/lib/utils';

/**
 * Tela de carregamento do painel. Aparece no mesmo instante do clique (o Next
 * já tem este arquivo pré-carregado) com o título e a forma da tela de destino,
 * para o lojista ver que o clique funcionou antes de os dados chegarem.
 */

type SkeletonVariant =
  'store' | 'list' | 'form' | 'cards' | 'detail' | 'board' | 'catalog' | 'chat' | 'pos' | 'kds';

interface RouteSkeleton {
  /** Título real da página; `null` quando depende do registro (nome do produto…). */
  title: string | null;
  variant: SkeletonVariant;
  back?: boolean;
}

const EXACT_ROUTES: Record<string, RouteSkeleton> = {
  '/dashboard/orders': { title: 'Pedidos', variant: 'board' },
  '/dashboard/pos': { title: null, variant: 'pos' },
  '/dashboard/kds': { title: null, variant: 'kds' },
  '/dashboard/dining-room': { title: 'Salão', variant: 'cards' },
  '/dashboard/catalog': { title: 'Produtos', variant: 'catalog' },
  '/dashboard/catalog/categories': { title: 'Categorias', variant: 'list' },
  '/dashboard/catalog/categories/new': { title: 'Nova categoria', variant: 'form', back: true },
  '/dashboard/catalog/products/new': { title: 'Novo produto', variant: 'form', back: true },
  '/dashboard/catalog/archived': { title: 'Arquivados', variant: 'list', back: true },
  '/dashboard/catalog/review': { title: 'Revisão do cardápio', variant: 'list', back: true },
  '/dashboard/customers': { title: 'Clientes', variant: 'list' },
  '/dashboard/customers/return': { title: 'Volta pra cá', variant: 'list', back: true },
  '/dashboard/offers': { title: 'Ofertas', variant: 'cards' },
  '/dashboard/offers/new': { title: 'Criar oferta', variant: 'cards', back: true },
  '/dashboard/offers/new/promotion': { title: 'Criar promoção', variant: 'form', back: true },
  '/dashboard/offers/new/combo': { title: 'Criar combo', variant: 'form', back: true },
  '/dashboard/offers/new/automatic': {
    title: 'Criar oferta automática',
    variant: 'form',
    back: true,
  },
  '/dashboard/coupons': { title: 'Cupons', variant: 'list' },
  '/dashboard/loyalty': { title: 'Fidelidade', variant: 'form' },
  '/dashboard/reviews': { title: 'Avaliações', variant: 'list' },
  '/dashboard/reports': { title: 'Relatórios', variant: 'cards' },
  '/dashboard/assistant': { title: 'Assistente', variant: 'chat' },
  '/dashboard/plan': { title: 'Plano e cobrança', variant: 'cards' },
  '/dashboard/delivery': { title: 'Áreas e taxas de entrega', variant: 'form' },
  '/dashboard/stores': { title: 'Unidades', variant: 'list' },
};

const STORE_SECTION_TITLES: Record<string, string> = {
  general: 'Nome e contato',
  hours: 'Horários e feriados',
  address: 'Endereço da loja',
  payments: 'Pagamentos',
  appearance: 'Aparência e banners',
  display: 'Dados exibidos no cardápio',
  operations: 'Entrega e retirada',
  tables: 'Mesas e QR Codes',
  setup: 'Configurar a loja',
};

export function resolveRouteSkeleton(pathname: string): RouteSkeleton | 'overview' {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/dashboard') return 'overview';
  const exact = EXACT_ROUTES[path];
  if (exact) return exact;

  const store = path.match(/^\/dashboard\/stores\/[^/]+(?:\/([^/]+))?/);
  if (store) {
    const section = store[1];
    if (!section) return { title: 'Minha loja', variant: 'store' };
    return { title: STORE_SECTION_TITLES[section] ?? null, variant: 'form', back: true };
  }
  if (/^\/dashboard\/catalog\/(products|categories)\/[^/]+\/edit$/.test(path)) {
    return { title: null, variant: 'form', back: true };
  }
  if (/^\/dashboard\/catalog\/categories\/[^/]+$/.test(path)) {
    return { title: null, variant: 'detail', back: true };
  }
  if (/^\/dashboard\/plan\/invoices\/[^/]+$/.test(path)) {
    return { title: null, variant: 'detail', back: true };
  }
  if (/^\/dashboard\/customers\/[^/]+$/.test(path)) {
    return { title: null, variant: 'detail', back: true };
  }
  if (/^\/dashboard\/offers\/(combos|promotions)\/[^/]+$/.test(path)) {
    return { title: null, variant: 'form', back: true };
  }
  if (/^\/dashboard\/offers\/[^/]+$/.test(path)) {
    return { title: 'Editar oferta', variant: 'form', back: true };
  }
  return { title: null, variant: 'list' };
}

function Bone({ className }: { className: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('bg-surface-tertiary block rounded-lg motion-safe:animate-pulse', className)}
    />
  );
}

function SkeletonHeader({ title, back }: { title: string | null; back?: boolean }) {
  return (
    <div className="mb-5 flex items-start gap-2 sm:mb-7 sm:gap-3">
      {back ? <Bone className="-ml-1 size-10 shrink-0 rounded-lg" /> : null}
      <div className="min-w-0 flex-1">
        {title ? (
          <h1 className="font-display text-text-primary sm:text-title text-[1.75rem] leading-[1.1] font-semibold tracking-[-0.01em] text-balance">
            {title}
          </h1>
        ) : (
          <Bone className="h-8 w-56 max-w-[70%]" />
        )}
        <Bone className="mt-2.5 h-4 w-full max-w-md" />
      </div>
    </div>
  );
}

function ListBody() {
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <Bone className="h-11 flex-1 rounded-xl sm:max-w-sm" />
        <Bone className="h-11 w-28 rounded-xl" />
      </div>
      <div className="border-border bg-surface overflow-hidden rounded-[0.875rem] border">
        {Array.from({ length: 6 }, (_, index) => (
          <div
            key={index}
            className={cn(
              'flex min-h-[4.25rem] items-center gap-3 px-4',
              index > 0 && 'border-t border-[rgb(28_25_21/0.07)]! dark:border-white/[0.07]!',
            )}
          >
            <Bone className="size-10 shrink-0 rounded-full" />
            <span className="flex flex-1 flex-col gap-2">
              <Bone className="h-3.5 w-[55%]" />
              <Bone className="h-3 w-[35%]" />
            </span>
            <Bone className="h-6 w-16 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

function FormBody() {
  return (
    <div className="max-w-3xl space-y-4">
      {[3, 2, 2].map((fields, card) => (
        <div key={card} className="border-border bg-surface rounded-[0.875rem] border p-4 sm:p-5">
          <Bone className="h-5 w-40" />
          <div className="mt-4 space-y-4">
            {Array.from({ length: fields }, (_, field) => (
              <div key={field} className="space-y-2">
                <Bone className="h-3.5 w-28" />
                <Bone className="h-11 w-full rounded-xl" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function CardsBody() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 xl:gap-4">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="border-border bg-surface rounded-[0.875rem] border p-4">
          <Bone className="size-10 rounded-xl" />
          <Bone className="mt-4 h-4 w-[60%]" />
          <Bone className="mt-2 h-3 w-[85%]" />
          <Bone className="mt-1.5 h-3 w-[45%]" />
        </div>
      ))}
    </div>
  );
}

function DetailBody() {
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-4">
        <div className="border-border bg-surface rounded-[0.875rem] border p-4 sm:p-5">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <span key={index} className="space-y-2">
                <Bone className="h-3 w-16" />
                <Bone className="h-6 w-20" />
              </span>
            ))}
          </div>
        </div>
        <ListBody />
      </div>
      <div className="border-border bg-surface hidden h-64 rounded-[0.875rem] border p-4 xl:block">
        <Bone className="h-5 w-32" />
        <Bone className="mt-4 h-3 w-full" />
        <Bone className="mt-2 h-3 w-[80%]" />
      </div>
    </div>
  );
}

function BoardSkeleton() {
  return (
    <div>
      <h1 className="font-display text-text-primary text-[1.875rem] leading-9 font-semibold tracking-[-0.01em] xl:text-4xl xl:leading-11">
        Pedidos
      </h1>
      <Bone className="mt-2 h-4 w-44" />
      <div className="mt-4 flex gap-2 md:hidden">
        <Bone className="h-12 flex-1 rounded-xl" />
      </div>
      <div className="mt-4 hidden gap-2 xl:flex">
        {['w-20', 'w-24', 'w-24', 'w-44'].map((width, index) => (
          <Bone key={index} className={cn('h-11 rounded-full', width)} />
        ))}
      </div>
      <div className="mt-4 flex gap-3.5">
        {Array.from({ length: 4 }, (_, index) => (
          <section
            key={index}
            className={cn(
              'bg-surface-tertiary/60 min-w-0 flex-1 rounded-[0.875rem] p-2.5',
              index > 0 && (index > 2 ? 'hidden xl:block' : 'hidden md:block'),
            )}
          >
            <Bone className="bg-surface h-10" />
            <div className="mt-3 space-y-3">
              <Bone className="bg-surface h-44 rounded-[0.875rem]" />
              <Bone className="bg-surface h-36 rounded-[0.875rem]" />
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

/** Lista de produtos: mesma forma da tela, sem pular ao carregar. */
export function CatalogProductsSkeleton() {
  const bone = 'bg-[#E7E2DA] dark:bg-white/10 motion-safe:animate-pulse';
  return (
    <div>
      <div className="pt-1 pb-1 xl:pb-5">
        <h1 className="font-display text-text-primary text-[1.875rem] leading-tight font-semibold xl:text-4xl">
          Produtos
        </h1>
        <p className="text-text-secondary mt-0.5 text-[0.8125rem] xl:text-[0.9375rem]">
          Carregando o catálogo…
        </p>
      </div>
      <div className="flex gap-2 pt-2 pb-3 xl:hidden" aria-hidden="true">
        <span className={`h-11 w-[5.25rem] rounded-full ${bone}`} />
        <span className={`h-11 w-28 rounded-full ${bone}`} />
        <span className={`h-11 w-[8.25rem] rounded-full ${bone}`} />
      </div>
      <div className="flex flex-col gap-3 xl:gap-4" aria-hidden="true">
        {[3, 2].map((rows, card) => (
          <div key={card} className="border-border bg-surface rounded-[0.875rem] border">
            <div className="flex min-h-14 items-center px-4">
              <span className={`h-4 w-[45%] rounded ${bone}`} />
            </div>
            {Array.from({ length: rows }, (_, row) => (
              <div
                key={row}
                className="flex min-h-[4.5rem] items-center gap-3 border-t border-[rgb(28_25_21/0.07)]! px-3 dark:border-white/[0.07]!"
              >
                <span className={`size-[3.25rem] shrink-0 rounded-[0.625rem] ${bone}`} />
                <span className="flex flex-1 flex-col gap-2">
                  <span className={`h-3.5 w-[60%] rounded ${bone}`} />
                  <span className={`h-3 w-[40%] rounded ${bone}`} />
                </span>
                <span className={`mr-4 h-[1.625rem] w-11 rounded-full ${bone}`} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function PosSkeleton() {
  return (
    <div className="bg-papel min-h-[calc(100dvh-3.5rem)] md:grid md:grid-cols-[minmax(0,1fr)_21rem] xl:grid-cols-[minmax(0,1fr)_25rem]">
      <div className="space-y-3 p-4 xl:px-6">
        <Bone className="h-12 w-full rounded-xl" />
        <Bone className="h-11 w-3/4 rounded-full" />
        <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 9 }, (_, index) => (
            <Bone key={index} className="h-24 rounded-xl" />
          ))}
        </div>
      </div>
      <div className="bg-surface border-border hidden border-l p-4 md:block">
        <Bone className="h-12 w-full rounded-xl" />
      </div>
    </div>
  );
}

function KdsSkeleton() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#16130f] text-white/70">
      <p className="text-sm font-medium">Abrindo a cozinha…</p>
    </div>
  );
}

const BODIES: Partial<Record<SkeletonVariant, () => React.ReactNode>> = {
  store: () => (
    <div className="space-y-6">
      <Bone className="h-64 rounded-xl sm:h-40" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Bone className="h-80 rounded-xl lg:h-[28rem]" />
        <div className="space-y-6">
          {[0, 1, 2].map((group) => (
            <Bone key={group} className="h-32 rounded-xl" />
          ))}
        </div>
      </div>
    </div>
  ),
  list: ListBody,
  form: FormBody,
  cards: CardsBody,
  detail: DetailBody,
  chat: () => (
    <div className="space-y-3">
      <Bone className="h-24 w-full max-w-2xl rounded-[0.875rem]" />
      <Bone className="h-16 w-[70%] max-w-xl rounded-[0.875rem]" />
      <Bone className="mt-6 h-14 w-full max-w-3xl rounded-2xl" />
    </div>
  ),
};

export function DashboardRouteSkeleton() {
  const pathname = usePathname() ?? '/dashboard';
  const route = resolveRouteSkeleton(pathname);
  // O painel já sabe os itens: a página aparece pronta, sem esperar.
  if (pathname === '/dashboard/more') return <MoreMenu />;
  if (route === 'overview') return <OverviewSkeleton />;

  const label = route.title ? `Carregando ${route.title}` : 'Carregando a página';
  let content: React.ReactNode;
  if (route.variant === 'board') content = <BoardSkeleton />;
  else if (route.variant === 'catalog') content = <CatalogProductsSkeleton />;
  else if (route.variant === 'pos') content = <PosSkeleton />;
  else if (route.variant === 'kds') content = <KdsSkeleton />;
  else {
    const Body = BODIES[route.variant] ?? ListBody;
    content = (
      <>
        <SkeletonHeader title={route.title} back={route.back} />
        <Body />
      </>
    );
  }

  return (
    <div role="status" aria-busy="true" aria-label={label} data-route-skeleton={route.variant}>
      {content}
      <span className="sr-only">{label}…</span>
    </div>
  );
}
