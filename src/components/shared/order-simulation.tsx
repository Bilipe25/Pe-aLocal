'use client';
import { useInteractive } from '@/components/shared/use-interactive';

import Image from 'next/image';
import { useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  Check,
  ChefHat,
  CircleCheck,
  Minus,
  Plus,
  RotateCcw,
  Smartphone,
  Store,
} from 'lucide-react';
import { trackMarketingEvent } from '@/lib/marketing/analytics';
import { formatBRL } from '@/content/marketing';

export type SampleDish = {
  name: string;
  cents: number;
  photo?: string;
  extra?: { name: string; cents: number };
};
type Stage = 'menu' | 'received' | 'preparing' | 'ready';
const titles = {
  menu: 'Monte seu pedido',
  received: 'Novo pedido',
  preparing: 'Em preparo',
  ready: 'Pronto para retirada',
};
const next = { menu: 'received', received: 'preparing', preparing: 'ready' } as const;
const action = {
  menu: 'Simular pedido',
  received: 'Iniciar preparo',
  preparing: 'Marcar como pronto',
};
const button =
  'flex w-full min-h-12 items-center justify-center gap-2 rounded-xl bg-tinta text-papel font-semibold px-2 py-3 transition-colors hover:bg-brand-700';
const control =
  'flex size-11 shrink-0 items-center justify-center rounded-lg text-brand-700 disabled:text-text-secondary disabled:opacity-50 enabled:hover:bg-brand-50';

// O ensaio usa apenas os itens recebidos e o estado local, sem acesso ao carrinho ou à API de pedidos.
export function OrderSimulation({
  shop,
  dish,
  segment,
  children,
}: {
  shop: string;
  dish: SampleDish;
  segment?: string;
  children?: ReactNode;
}) {
  const interactive = useInteractive();
  const [stage, setStage] = useState<Stage>('menu');
  const [qty, setQty] = useState(1);
  const [extra, setExtra] = useState(false);
  const receipt = useRef<HTMLDivElement>(null);
  const total = (qty * dish.cents + (extra && dish.extra ? dish.extra.cents : 0)) / 100;
  const customer = stage === 'menu';
  function change(to: Stage) {
    if (to === stage) return;
    setStage(to);
    trackMarketingEvent('demo_view', {
      view: to === 'menu' ? 'cliente' : 'loja',
      stage: to,
      segment: segment ?? 'painel',
    });
    requestAnimationFrame(() => {
      const el = receipt.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      const rect = el.getBoundingClientRect();
      if (rect.top < 82 || rect.bottom > window.innerHeight) el.scrollIntoView({ block: 'start' });
    });
  }
  return (
    <div className="mx-auto w-full max-w-[28rem] min-w-0">
      <div
        className="flex rounded-xl bg-[#e8d9c2] p-1"
        role="group"
        aria-label="Visão da demonstração"
      >
        {[Smartphone, Store].map((Icon, i) => (
          <button
            disabled={!interactive}
            type="button"
            key={i}
            className="aria-pressed:bg-papel aria-pressed:text-brand-700 flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold aria-pressed:shadow-sm"
            aria-pressed={i === 0 ? customer : !customer}
            onClick={() => change(i === 0 ? 'menu' : customer ? 'received' : stage)}
          >
            <Icon size={17} aria-hidden />
            {i === 0 ? 'Seu cliente' : 'Sua loja'}
          </button>
        ))}
      </div>
      <div
        ref={receipt}
        tabIndex={-1}
        aria-label={titles[stage]}
        role="group"
        className="focus-visible:ring-brand-600 mt-3 scroll-mt-24 rounded-2xl focus:outline-none focus-visible:ring-2"
      >
        {customer ? (
          <div className="bg-papel overflow-hidden rounded-2xl shadow-sm">
            {dish.photo && (
              <div className="relative">
                <Image
                  unoptimized
                  width={610}
                  height={610}
                  loading="lazy"
                  alt={dish.name}
                  src={dish.photo}
                  className="h-36 w-full object-cover object-[50%_60%] sm:h-48"
                />
                <div className="font-display absolute inset-x-0 bottom-0 bg-linear-to-t from-black/85 to-transparent px-4 pt-10 pb-3 text-xl font-bold text-white">
                  {shop}
                </div>
              </div>
            )}
            <div className="p-4 sm:p-5">
              {!dish.photo && <p className="text-text-secondary text-sm break-words">{shop}</p>}
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-display text-xl leading-tight font-bold break-words max-[360px]:text-lg">
                    {dish.name}
                  </h3>
                  <span className="font-mono text-sm">{formatBRL(dish.cents / 100)}</span>
                </div>
                <div className="border-border flex items-center rounded-xl border">
                  <button
                    disabled={!interactive || qty === 1}
                    type="button"
                    className={control}

                    aria-label="Diminuir quantidade"
                    onClick={() => setQty(qty - 1)}
                  >
                    <Minus size={18} />
                  </button>
                  <output className="min-w-4 text-center font-semibold" aria-label="Quantidade">
                    {qty}
                  </output>
                  <button
                    disabled={!interactive || qty === 9}
                    type="button"
                    className={control}

                    aria-label="Aumentar quantidade"
                    onClick={() => setQty(qty + 1)}
                  >
                    <Plus size={18} />
                  </button>
                </div>
              </div>
              {dish.extra && (
                <label className="border-border my-3 flex min-h-13 cursor-pointer flex-wrap items-center gap-2 border-y border-dashed py-2 text-sm">
                  <input
                    type="checkbox"
                    disabled={!interactive}
                    checked={extra}
                    onChange={(e) => setExtra(e.target.checked)}
                    className="accent-brand-600 size-5"
                  />
                  {dish.extra.name}
                  <span className="ml-auto font-mono">+ {formatBRL(dish.extra.cents / 100)}</span>
                </label>
              )}
              <button
                disabled={!interactive}
                type="button"
                className={button + ' mt-3 flex-wrap'}
                onClick={() => change('received')}
              >
                {action.menu}{' '}
                <span aria-live="polite" className="font-mono text-sm">
                  {formatBRL(total)}
                </span>
                <ArrowRight size={17} aria-hidden />
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-papel mk-print relative rounded-t-xl p-5 shadow-sm after:absolute after:inset-x-0 after:top-full after:h-2 after:bg-[radial-gradient(circle_at_top,var(--color-papel)_68%,transparent_70%)] after:bg-size-[12px_9px]">
            <div className="flex items-center justify-between gap-1">
              <h3
                className="font-display flex items-center gap-2 text-xl font-bold text-[#285b40]"
                aria-live="polite"
              >
                {stage === 'preparing' ? <ChefHat aria-hidden /> : <CircleCheck aria-hidden />}
                {titles[stage]}
              </h3>
              <b className="font-mono text-sm">#0042</b>
            </div>
            <p className="text-text-secondary mt-2 text-sm break-words">{shop} · Retirada</p>
            <div className="border-border my-4 space-y-2 border-y border-dashed py-4 text-sm">
              <p className="flex flex-wrap justify-between gap-2">
                <b className="min-w-0 break-words">
                  {qty} × {dish.name}
                </b>
                <span className="font-mono">{formatBRL((qty * dish.cents) / 100)}</span>
              </p>
              {extra && dish.extra && (
                <p className="flex flex-wrap justify-between gap-2">
                  1 × {dish.extra.name}
                  <span className="font-mono">{formatBRL(dish.extra.cents / 100)}</span>
                </p>
              )}
            </div>
            <p className="mb-5 flex flex-wrap justify-between font-bold">
              Total<span className="font-mono">{formatBRL(total)}</span>
            </p>
            {stage === 'ready' ? (
              <>
                <p className="text-text-secondary mb-4 text-sm">
                  {children
                    ? 'Agora imagine esse pedido chegando na sua loja.'
                    : 'Teste concluído. Nenhum pedido foi registrado.'}
                </p>
                {children}
              </>
            ) : (
              <button type="button" className={button} onClick={() => change(next[stage])}>
                {action[stage]}{' '}
                {stage === 'preparing' ? <Check size={18} /> : <ArrowRight size={18} />}
              </button>
            )}
            <button
              disabled={!interactive}
              type="button"
              className="mx-auto mt-2 flex min-h-11 items-center gap-2 text-sm font-semibold underline underline-offset-4"
              onClick={() => {
                setQty(1);
                setExtra(false);
                change('menu');
              }}
            >
              <RotateCcw size={15} />
              Simular de novo
            </button>
          </div>
        )}
      </div>
      <p className="text-text-secondary mt-4 text-center text-sm">
        Só uma simulação, sem envio ou cobrança.
      </p>
    </div>
  );
}
