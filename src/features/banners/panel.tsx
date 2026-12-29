'use client';
import Link from 'next/link';
import { offerLabel, couponLabel } from '@/domain/banners/menu-batch';
import { useState, useTransition } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Plus,
  BadgePercent,
  Ticket,
  Package,
  Megaphone,
  Trash2,
  Search,
} from 'lucide-react';
import { BannerCard } from '@/components/storefront/menu-banners';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  storeLocalDateTime,
  storeWallTimeAsUtc,
  addLocalDays,
} from '@/features/stores/availability';
import type { MenuBannerCommand } from '@/schemas/menu-banner';
import { formatCurrency } from '@/lib/utils';
import { updateMenuBanner } from '@/features/banners/actions';
import { OfferTabs } from './tabs';
import type { PanelData, Row, Target } from './model';
import './panel.css';

const kinds = [
  ['OFFER', 'Oferta', 'Preço menor', BadgePercent],
  ['COUPON', 'Cupom', 'Desconto no pedido', Ticket],
  ['PRODUCT', 'Produto', 'Novidade ou favorito', Package],
  ['NOTICE', 'Aviso', 'Horário ou recado', Megaphone],
] as const;
const ref = ({ id, version }: Row) => ({ id, version });
function choice(data: PanelData, t: Target) {
  return data.choices.find(
    (c) =>
      c.card.kind === t.kind &&
      c.id ===
        (t.kind === 'OFFER'
          ? t.offerId
          : t.kind === 'PRODUCT'
            ? t.productId
            : t.kind === 'COUPON'
              ? t.couponId
              : ''),
  );
}
function initial(data: PanelData, kind: Target['kind']): Target {
  const id = data.choices.find((c) => c.available && c.card.kind === kind)?.id ?? '';
  if (kind === 'COUPON') return { kind, couponId: id };
  if (kind === 'PRODUCT') return { kind, productId: id, badgeText: 'Novidade' };
  if (kind === 'OFFER') return { kind, offerId: id };
  return { kind, title: '', subtitle: '' };
}
function stamp(value: string, zone: string) {
  const dt = storeLocalDateTime(new Date(value), zone);
  return dt.date + 'T' + dt.time;
}
function dateLabel(value: string, data: PanelData) {
  const [day, time] = stamp(value, data.timeZone).split('T');
  const today = stamp(data.now, data.timeZone).split('T')[0];
  const hour = time.replace(/:00$/, 'h');
  if (time === '00:00' && day === addLocalDays(today, 1)) return 'Até o fim de hoje';
  return (
    (day === today
      ? 'Hoje até as '
      : 'Até ' + day.slice(5).split('-').reverse().join('/') + ' às ') + hour
  );
}
function Preview({ data, target, end }: { data: PanelData; target: Target; end: string }) {
  const opt = choice(data, target);
  const card =
    target.kind === 'NOTICE'
      ? {
          kind: 'NOTICE' as const,
          id: 'preview',
          title: target.title || 'Título do aviso',
          subtitle: target.subtitle || 'Escreva uma frase curta.',
        }
      : opt
        ? {
            ...opt.card,
            label:
              target.kind === 'COUPON'
                ? couponLabel(new Date(end), data.timeZone, new Date(data.now))
                : target.kind === 'PRODUCT'
                  ? target.badgeText || 'Novidade'
                  : offerLabel(new Date(data.now), new Date(end), data.timeZone, opt.endMinute),
          }
        : null;
  return (
    <div className="bn-preview">
      {card ? (
        <BannerCard card={card} product={opt?.product} color={data.color} />
      ) : (
        <p>
          {target.kind === 'COUPON'
            ? 'Selecione um cupom público disponível.'
            : 'Selecione um item disponível.'}
        </p>
      )}
    </div>
  );
}
function name(data: PanelData, t: Target) {
  return t.kind === 'NOTICE' ? t.title : (choice(data, t)?.card.title ?? 'Item indisponível');
}
export function BannerPanel({ data }: { data: PanelData }) {
  const { rows, canEdit } = data;
  const visible = rows.filter((r) => r.visible);
  const [editor, setEditor] = useState<Row | null | undefined>(undefined);
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  function change(command: MenuBannerCommand) {
    setError('');
    setMessage('');
    start(async () => {
      try {
        const result = await updateMenuBanner(data.storeId, command);
        if (!result.success) {
          setError(result.error.message);
          return;
        }
        setEditor(undefined);
        setMessage(
          command.action === 'ARCHIVE'
            ? 'Banner excluído.'
            : command.action === 'MOVE'
              ? 'Ordem atualizada.'
              : 'Alterações salvas.',
        );
      } catch {
        setError('Não foi possível salvar. Confira a lista e tente novamente.');
      }
    });
  }
  function edit(row: Row | null) {
    setMessage('');
    setError('');
    setEditor(row);
    window.scrollTo({ top: 0 });
  }
  if (editor !== undefined)
    return (
      <Editor
        data={data}
        row={editor}
        close={() => {
          setError('');
          setEditor(undefined);
        }}
        change={change}
        pending={pending}
        error={error}
      />
    );
  const create = canEdit && (
    <button className="bn-main" disabled={pending} onClick={() => edit(null)}>
      <Plus size={21} /> Criar banner
    </button>
  );
  return (
    <div className="bn-panel">
      <div className="bn-columns">
        <div>
          <header>
            <h1>Ofertas</h1>
            {create}
          </header>
          <div className="bn-intro">
            <OfferTabs banners count={visible.length} />
            <p>Aparecem no topo do seu cardápio. Use até 3.</p>
          </div>
          {message && <p role="status">{message}</p>}
          {error && <p role="alert">{error}</p>}
          {!rows.length && (
            <div className="bn-box">
              <h2>Seu primeiro banner</h2>
              <p>Escolha uma oferta, um produto ou um aviso. A arte é montada automaticamente.</p>
            </div>
          )}
          <div className="bn-list">
            {rows.map((r, i) => {
              const current = ref(r);
              const label = name(data, r.target);
              return (
                <section className="bn-box" key={r.id} aria-label={label}>
                  <Preview data={data} target={r.target} end={r.endsAt} />
                  <div className="bn-line">
                    <div>
                      <strong>{r.visible ? 'No ar' : 'Fora do ar'}</strong>
                      <p>{r.reason || dateLabel(r.endsAt, data)}</p>
                    </div>
                    {canEdit && (
                      <button
                        className="bn-switch"
                        type="button"
                        role="switch"
                        aria-label={'Ativar ' + label}
                        aria-checked={r.active}
                        disabled={pending}
                        onClick={() => {
                          if (r.active) change({ action: 'DISABLE', current });
                          else if (
                            rows.filter((x) => x.reserved).length >= 3 ||
                            r.endsAt <= data.now ||
                            (!choice(data, r.target)?.available && r.target.kind !== 'NOTICE')
                          )
                            edit(r);
                          else
                            change({
                              action: 'SAVE',
                              target: r.target,
                              endsAt: r.endsAt,
                              current,
                              isActive: true,
                            });
                        }}
                      />
                    )}
                  </div>
                  <div className="bn-metrics">
                    {r.metrics ? (
                      <>
                        <span>
                          <strong>{r.metrics.taps.toLocaleString('pt-BR')}</strong>{' '}
                          {r.metrics.taps === 1 ? 'toque' : 'toques'}
                        </span>
                        {r.target.kind !== 'NOTICE' && (
                          <span>
                            <strong>{r.metrics.orders.toLocaleString('pt-BR')}</strong>{' '}
                            {r.metrics.orders === 1 ? 'pedido' : 'pedidos'}
                          </span>
                        )}
                      </>
                    ) : (
                      <span>Contagem indisponível</span>
                    )}
                  </div>
                  {canEdit && (
                    <div className="bn-tools">
                      {([-1, 1] as const).map((step) => (
                        <button
                          key={step}
                          aria-label={(step < 0 ? 'Subir ' : 'Descer ') + label}
                          disabled={pending || !rows[i + step]}
                          onClick={() =>
                            change({
                              action: 'MOVE',
                              current,
                              neighbor: ref(rows[i + step]),
                              direction: step < 0 ? 'UP' : 'DOWN',
                            })
                          }
                        >
                          {step < 0 ? <ArrowUp size={19} /> : <ArrowDown size={19} />}
                        </button>
                      ))}
                      <ConfirmDialog
                        title="Excluir banner?"
                        description={
                          'O banner “' + label + '” sairá da lista. O item original será mantido.'
                        }
                        confirmLabel="Excluir"
                        destructive
                        trigger={
                          <button aria-label={'Excluir ' + label} disabled={pending}>
                            <Trash2 size={18} />
                          </button>
                        }
                        onConfirm={() => change({ action: 'ARCHIVE', current })}
                      />
                      <button disabled={pending} onClick={() => edit(r)}>
                        Editar
                      </button>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
          {rows.some((r) => r.metrics && r.target.kind !== 'NOTICE') && (
            <p className="bn-rule">
              Cada banner conta uma vez por pedido entregue e pago com o produto, a oferta ou o
              cupom anunciado. O pedido deve ser feito na mesma visita, até 30 minutos após o toque.
            </p>
          )}
        </div>
        <aside>
          <h2>Seu cardápio agora</h2>
          <div className="bn-phone">
            <div
              className="bn-hero"
              style={{
                backgroundColor: data.color,
                backgroundImage: data.cover
                  ? 'linear-gradient(#0003,#000b),url(' + JSON.stringify(data.cover) + ')'
                  : 'linear-gradient(#0003,#000b)',
              }}
            >
              {data.name}
            </div>
            <div className="bn-search">
              <Search size={16} /> Buscar no cardápio
            </div>
            <div className="bn-strip">
              {visible.map((r) => (
                <Preview key={r.id} data={data} target={r.target} end={r.endsAt} />
              ))}
            </div>
            <div className="bn-categories">
              {data.categories.map((c, i) => (
                <span key={i}>{c}</span>
              ))}
            </div>
          </div>
        </aside>
      </div>
      <div className="bn-mobile">{create}</div>
    </div>
  );
}
type EditorProps = {
  data: PanelData;
  row: Row | null;
  pending: boolean;
  error: string;
  change: (command: MenuBannerCommand) => void;
  close: () => void;
};
function Editor({ data, row, change, pending, error, close }: EditorProps) {
  const { timeZone: zone, now } = data;
  const today = stamp(now, zone).slice(0, 10);
  const midnight = (days: number) =>
    storeWallTimeAsUtc(addLocalDays(today, days), '00:00', zone).toISOString();
  const [target, setTarget] = useState<Target>(() => row?.target ?? initial(data, 'OFFER'));
  const [until, setUntil] = useState(row?.endsAt ?? midnight(1));
  const [replace, setReplace] = useState('');
  const opt = choice(data, target);
  const deadline = opt?.deadline;
  const end = deadline && until > deadline ? deadline : until;
  const reserved = data.rows.filter((r) => r.reserved && r.id !== row?.id);
  const full = reserved.length >= 3;
  const available = data.choices.filter((c) => c.card.kind === target.kind && c.available);
  const submit = (active: boolean) => {
    const other = reserved.find((r) => r.id === replace);
    change({
      action: 'SAVE',
      isActive: active,
      target,
      endsAt: end,
      ...(row ? { current: ref(row) } : {}),
      ...(active && full && other ? { replace: ref(other) } : {}),
    });
  };
  const disabled = pending || !end || end <= now || (target.kind !== 'NOTICE' && !opt?.available);
  return (
    <form
      className="bn-panel bn-editor"
      onSubmit={(e) => {
        e.preventDefault();
        submit(true);
      }}
    >
      <header>
        <button type="button" aria-label="Voltar à lista" disabled={pending} onClick={close}>
          <ArrowLeft />
        </button>
        <h1>{row ? 'Editar banner' : 'Novo banner'}</h1>
      </header>
      <div className="bn-box">
        <h2>Como o cliente vai ver</h2>
        <Preview data={data} target={target} end={end || now} />
        <h2>O que vai no banner?</h2>
        <div className="bn-kinds">
          {kinds.map(([kind, title, subtitle, Icon]) => (
            <button
              type="button"
              key={kind}

              aria-pressed={target.kind === kind}
              onClick={() => {
                if (kind !== target.kind) setTarget(initial(data, kind));
              }}
            >
              <Icon size={21} />
              <strong>{title}</strong>
              <small>{subtitle}</small>
            </button>
          ))}
        </div>
        {target.kind === 'NOTICE' ? (
          <>
            <label>
              Título
              <input
                required
                maxLength={60}
                value={target.title}
                onChange={(e) => setTarget({ ...target, title: e.target.value })}
              />
            </label>
            <label>
              Frase
              <input
                required
                maxLength={120}
                value={target.subtitle}
                onChange={(e) => setTarget({ ...target, subtitle: e.target.value })}
              />
            </label>
          </>
        ) : (
          <>
            {available.length ? (
              <label>
                {target.kind === 'OFFER'
                  ? 'Qual oferta?'
                  : target.kind === 'COUPON'
                    ? 'Qual cupom público?'
                    : 'Qual produto?'}
                <select
                  required
                  value={opt?.available ? opt.id : ''}
                  onChange={(e) =>
                    setTarget(
                      target.kind === 'OFFER'
                        ? { ...target, offerId: e.target.value }
                        : target.kind === 'COUPON'
                          ? { ...target, couponId: e.target.value }
                          : { ...target, productId: e.target.value },
                    )
                  }
                >
                  <option value="" disabled>
                    Escolha um item
                  </option>
                  {available.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.card.kind === 'COUPON'
                        ? c.card.code + ' · ' + c.card.title
                        : c.card.title + ' por ' + formatCurrency(c.card.price)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="bn-empty">
                {target.kind === 'OFFER'
                  ? 'Nenhuma oferta de preço promocional disponível. '
                  : target.kind === 'COUPON'
                    ? 'Nenhum cupom público disponível. Em Cupons, escolha “Autorizar em Banners”. '
                    : 'Nenhum produto disponível. '}
                <a
                  href={
                    target.kind === 'OFFER'
                      ? '/dashboard/offers/new/promotion'
                      : target.kind === 'COUPON'
                        ? '/dashboard/coupons'
                        : '/dashboard/products'
                  }
                >
                  {target.kind === 'OFFER'
                    ? 'Criar oferta'
                    : target.kind === 'COUPON'
                      ? 'Ver cupons'
                      : 'Ver produtos'}
                </a>
                {target.kind === 'COUPON' && (
                  <>
                    {' '}
                    · <Link href="/dashboard/coupons?novo=1">Criar cupom</Link>
                  </>
                )}
              </p>
            )}
            {target.kind === 'PRODUCT' && (
              <label>
                Selo
                <input
                  maxLength={24}
                  required
                  value={target.badgeText}
                  onChange={(e) => setTarget({ ...target, badgeText: e.target.value })}
                />
              </label>
            )}
          </>
        )}
        <h2>Até quando?</h2>
        <div className="bn-dates">
          {[
            ['Hoje', midnight(1)],
            ['Domingo', midnight(1 + ((7 - new Date(today).getUTCDay()) % 7))],
            ...(deadline
              ? [[target.kind === 'COUPON' ? 'Fim do cupom' : 'Fim da oferta', deadline]]
              : []),
          ]
            .filter(
              ([, value], index, options) =>
                target.kind !== 'COUPON' ||
                !options.slice(index + 1).some(([, other]) => other === value),
            )
            .map(([text, value]) => (
              <button
                key={text}
                type="button"
                disabled={!!deadline && value > deadline}
                aria-pressed={end === value}
                onClick={() => setUntil(value)}
              >
                {text}
              </button>
            ))}
        </div>
        <label>
          Horário da loja
          <input
            type="datetime-local"
            required
            min={stamp(now, zone)}
            max={deadline ? stamp(deadline, zone) : undefined}
            value={end ? stamp(end, zone) : ''}
            onChange={(e) => {
              const [d, t] = e.target.value.split('T');
              setUntil(d && t ? storeWallTimeAsUtc(d, t, zone).toISOString() : '');
            }}
          />
        </label>
        {full && (
          <label>
            As três posições estão ocupadas. Qual banner deve sair?
            <select required value={replace} onChange={(e) => setReplace(e.target.value)}>
              <option value="">Escolher banner</option>
              {reserved.map((r) => (
                <option key={r.id} value={r.id}>
                  {name(data, r.target)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <footer>
        {error && <p role="alert">{error}</p>}
        {row && !row.active && (
          <button disabled={disabled} type="button" onClick={() => submit(false)}>
            Salvar desligado
          </button>
        )}
        <button className="bn-main" disabled={disabled || (full && !replace)}>
          {pending ? 'Salvando…' : row?.active ? 'Salvar alterações' : 'Colocar no ar'}
        </button>
      </footer>
    </form>
  );
}
