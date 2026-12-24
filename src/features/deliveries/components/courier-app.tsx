'use client';
import { useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Banknote,
  Ban,
  Bike,
  Check,
  ChefHat,
  ChevronDown,
  CircleCheck,
  Clock,
  CreditCard,
  Info,
  List,
  LogOut,
  MapPin,
  MapPinOff,
  MessageCircle,
  Navigation,
  PackageCheck,
  Phone,
  QrCode,
  Send,
  ShoppingBag,
  TriangleAlert,
  UserX,
  Wallet,
  Volume2,
  VolumeX,
  CornerDownRight,
} from 'lucide-react';
import { SignOutButton } from '@/components/dashboard/sign-out-button';
import { Button } from '@/components/ui/button';
import { normalizePhone } from '@/lib/brazil';
import { storeWhatsappUrl } from '@/lib/storefront/whatsapp';
import { formatCurrency as money } from '@/lib/utils';
import type { CourierView, StopCard } from '@/server/services/courier-view';
import { useRoute } from '../use-route';
import { cents, methodLabels, reasons, type Command } from '../commands';
import './courier.css';

type SendCommand = (body: Command) => Promise<boolean>;
const methods = ['CASH', 'CARD_ON_DELIVERY', 'PIX'] as const;
const icons = [Banknote, CreditCard, QrCode];
const issues = [UserX, MapPinOff, Ban, CreditCard, TriangleAlert];
function age(iso: string | undefined, now: number) {
  const m = Math.max(0, Math.floor((now - Date.parse(iso ?? '')) / 60000));
  return m ? 'há ' + m + ' min' : 'agora';
}
function Dock({ children }: { children: ReactNode }) {
  return <footer className="cr-dock">{children}</footer>;
}
function Contacts({ order: o }: { order: StopCard }) {
  const phone = normalizePhone(o.phone ?? '');
  return phone ? (
    <div className="cr-grid">
      <a
        target="_blank"
        rel="noopener noreferrer"
        href={storeWhatsappUrl(phone, 'Olá! Estou com seu pedido #' + o.number + '.') ?? undefined}
      >
        <MessageCircle />
        WhatsApp
      </a>
      <a href={'tel:+' + phone}>
        <Phone />
        Ligar
      </a>
    </div>
  ) : (
    <p>Telefone não informado</p>
  );
}
function Charge({ o, detail = false }: { o: StopCard; detail?: boolean }) {
  const Icon = o.method === 'PIX' ? QrCode : o.method === 'CASH' ? Banknote : CreditCard;
  const how = o.method === 'PIX' ? 'no Pix' : o.method === 'CASH' ? 'em dinheiro' : 'no cartão';
  if (o.paid)
    return (
      <div className="cr-band cr-paid">
        <CircleCheck />
        Já está pago. Não cobrar
      </div>
    );
  if (o.blocked)
    return (
      <div className="cr-band">
        <Info />
        Aguarde a confirmação da loja. Não cobre novamente.
      </div>
    );
  return detail ? (
    <section className="cr-band cr-charge">
      <b>
        <Icon />
        Cobrar {how}
      </b>
      <div className="cr-line">
        <strong>{money(o.total)}</strong>
        {o.method === 'CASH' && o.changeFor && o.changeFor > o.total ? (
          <div>
            Troco para {money(o.changeFor)}
            <br />
            <b>Leve {money(o.changeFor - o.total)}</b>
          </div>
        ) : null}
      </div>
    </section>
  ) : (
    <div className="cr-band">
      <Icon />
      Cobrar {money(o.total)} {how}
    </div>
  );
}
function Receive({ o, send }: { o: StopCard; send: SendCommand }) {
  const [method, setMethod] = useState<(typeof methods)[number]>(
    o.method === 'CARD_IN_PERSON' ? 'CARD_ON_DELIVERY' : o.method,
  );
  const [choice, setChoice] = useState(o.changeFor && o.changeFor > o.total ? 'change' : 'exact');
  const [value, setValue] = useState('');
  const cash = !o.paid && method === 'CASH';
  const amount =
    choice === 'exact' ? o.total : choice === 'change' ? (o.changeFor ?? 0) : cents(value);
  const valid = !cash || amount >= o.total;
  return (
    <>
      <div className="cr-card cr-total">
        Valor do pedido<strong>{money(o.total)}</strong>
      </div>
      {o.paid || o.blocked ? (
        <Charge o={o} />
      ) : (
        <>
          <h3>Como o cliente pagou?</h3>
          <div className="cr-grid options">
            {methods.map((m, i) => {
              const Icon = icons[i]!;
              return (
                <button
                  key={m}
                  disabled={o.reported && m !== 'PIX'}
                  aria-pressed={m === method}
                  onClick={() => setMethod(m)}
                >
                  <Icon />
                  {methodLabels[m]}
                </button>
              );
            })}
          </div>
          {cash && (
            <>
              <h3>Quanto o cliente deu?</h3>
              <div className="cr-grid">
                <button aria-pressed={choice === 'exact'} onClick={() => setChoice('exact')}>
                  Certinho
                </button>
                {o.changeFor && o.changeFor > o.total ? (
                  <button aria-pressed={choice === 'change'} onClick={() => setChoice('change')}>
                    {money(o.changeFor).replace(',00', '')}
                  </button>
                ) : null}
                <button aria-pressed={choice === 'other'} onClick={() => setChoice('other')}>
                  Outro
                </button>
              </div>
              {choice === 'other' && (
                <input
                  aria-label="Valor recebido em dinheiro"
                  inputMode="decimal"
                  placeholder="R$ 0,00"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                />
              )}
              <div role="status" className={'cr-band cr-line ' + (valid ? 'cr-paid' : '')}>
                {valid ? (
                  <>
                    Troco para devolver<strong>{money(amount - o.total)}</strong>
                  </>
                ) : (
                  'Informe pelo menos ' + money(o.total) + '.'
                )}
              </div>
              <p className="cr-muted">
                <Wallet />
                {money(o.total)} entram no dinheiro que está com você.
              </p>
            </>
          )}
          {method === 'PIX' && (
            <p className="cr-band">
              <Info />
              Confira se o Pix entrou na conta da loja antes de confirmar.
            </p>
          )}
        </>
      )}
      <Dock>
        <Button
          disabled={!valid || o.blocked}
          onClick={() =>
            send({
              kind: 'deliver',
              orderId: o.id,
              assignedAt: o.assignedAt,
              version: o.version,
              total: o.total,
              method: o.paid ? null : method,
              tendered: cash ? amount : null,
            })
          }
        >
          <Check />
          {o.paid ? 'Entreguei' : 'Recebi e entreguei'}
        </Button>
        <small>Depois você tem 10 segundos para desfazer</small>
      </Dock>
    </>
  );
}
function Problem({ o, send }: { o: StopCard; send: SendCommand }) {
  const [reason, setReason] = useState<(typeof reasons)[number]>();
  const [note, setNote] = useState('');
  return (
    <>
      <h3>O que aconteceu?</h3>
      <div className="cr-card cr-list">
        {reasons.map((r, i) => {
          const Icon = issues[i]!;
          return (
            <button key={r} aria-pressed={reason === r} onClick={() => setReason(r)}>
              <Icon />
              {r}
              <i />
            </button>
          );
        })}
      </div>
      <h3>Já tentou falar com o cliente?</h3>
      <Contacts order={o} />
      <textarea
        value={note}
        rows={2}
        maxLength={500}
        onChange={(e) => setNote(e.target.value)}
        aria-label="Contar mais (opcional)"
        placeholder="Contar mais (opcional)"
      />
      <div className="cr-band cr-info">
        <Info />O pedido não é cancelado. A loja recebe o aviso na hora e decide o que fazer.
      </div>
      <Dock>
        <Button
          className="cr-orange"
          disabled={!reason}
          onClick={() =>
            reason &&
            send({
              kind: 'issue',
              orderId: o.id,
              assignedAt: o.assignedAt,
              version: o.version,
              reason,
              note,
            })
          }
        >
          <Send />
          Avisar a loja
        </Button>
      </Dock>
    </>
  );
}
function Shift({ v, send }: { v: CourierView; send: SendCommand }) {
  const [all, setAll] = useState(false);
  const shift = v.shift!;
  const cash = v.done.reduce((sum, o) => sum + o.cash, 0);
  const earned = v.done.reduce((sum, o) => sum + (o.fee ?? 0), 0);
  const day = (d: Date) => d.toLocaleDateString('pt-BR', { timeZone: v.timeZone });
  const list = all ? v.done : v.done.filter((o) => day(new Date(o.at)) === day(new Date()));
  return (
    <>
      <section className="cr-card cr-balance">
        Dinheiro da loja com você<strong>{money(shift.initial + cash)}</strong>
        <hr />
        <div className="cr-line">
          Troco que você pegou no início<b>{money(shift.initial)}</b>
        </div>
        <div className="cr-line">
          Recebido em dinheiro<b>{money(cash)}</b>
        </div>
      </section>
      <div className="cr-grid cr-stats">
        <div className="cr-card">
          Entregas feitas<strong>{v.done.length}</strong>
        </div>
        {v.fee !== null && (
          <div className="cr-card">
            Você ganhou<strong>{money(earned)}</strong>
          </div>
        )}
      </div>
      <div className="cr-line">
        <h3>{all ? 'Entregas do turno' : 'Entregas de hoje'}</h3>
        <button className="cr-link" onClick={() => setAll(!all)}>
          {all ? 'Hoje' : 'Ver todas'}
        </button>
      </div>
      <div className="cr-card cr-list">
        {list.length ? (
          list.map((o) => {
            const Icon = !o.method
              ? CircleCheck
              : o.method === 'CASH'
                ? Banknote
                : o.method === 'PIX'
                  ? QrCode
                  : CreditCard;
            return (
              <div key={o.id}>
                <Icon />
                <div>
                  <b>
                    #{o.number} · {o.region}
                  </b>
                  <small>
                    {o.method ? methodLabels[o.method] : 'Já pago'} ·{' '}
                    {new Date(o.at).toLocaleTimeString('pt-BR', {
                      timeZone: v.timeZone,
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </small>
                </div>
                <b>{o.method ? money(o.total) : 'Pago'}</b>
              </div>
            );
          })
        ) : (
          <div>Nenhuma entrega neste período.</div>
        )}
      </div>
      <Button
        variant="outline"
        className="cr-close"
        disabled={!!v.route.length || shift.closing}
        onClick={() => send({ kind: 'close', shiftId: shift.id })}
      >
        <LogOut />
        {shift.closing ? 'Aguardando acerto da loja' : 'Encerrar e acertar com a loja'}
      </Button>
      <small className="text-center">
        {v.route.length
          ? 'Conclua as entregas em andamento primeiro.'
          : 'A loja confere o dinheiro e confirma o acerto'}
      </small>
    </>
  );
}
type Page = 'home' | 'route' | 'receive' | 'problem' | 'shift' | 'sort';
export function CourierApp({
  initial,
  tenantId,
  userId,
  name,
  stores,
}: {
  initial: CourierView;
  tenantId: string;
  userId: string;
  name: string;
  stores: { id: string; name: string }[];
}) {
  const {
    view: v,
    waiting,
    offline,
    busy,
    error,
    send,
    sync,
    discard,
    now,
    sound,
  } = useRoute(initial, tenantId, userId);
  const [page, setPage] = useState<Page>('home');
  const [focus, setFocus] = useState('');
  const [selected, select] = useState<string[]>([]);
  const [initialCash, setCash] = useState('0');
  const chosen = v.ready.filter((o) => selected.includes(o.id));
  const active = v.route.filter(
    (o) =>
      !o.pendingId &&
      !o.issue &&
      !waiting.some((w) => 'orderId' in w.body && w.body.orderId === o.id),
  );
  const o = active.find((x) => x.id === focus);
  const index = active.findIndex((x) => x.id === focus);
  const next = active[index + 1];
  const shift = page === 'shift' || v.shift?.closing;
  const detail = o && ['route', 'receive', 'problem', 'sort'].includes(page);
  const go = (p: Page, id = focus) => {
    setPage(p);
    setFocus(id);
    window.scrollTo(0, 0);
  };
  const submit: SendCommand = async (body) => {
    const ok = await send(body);
    if (ok) {
      if (body.kind === 'take') go('route', active[0]?.id ?? body.orders[0]?.id ?? '');
      else go('home', '');
      select([]);
    }
    return ok;
  };
  function move(i: number, by: number) {
    const orders = active.map((a) => a.id);
    orders.splice(i + by, 0, ...orders.splice(i, 1));
    void send({ kind: 'sort', orders });
  }
  const title =
    page === 'receive'
      ? 'Receber e entregar'
      : page === 'problem'
        ? 'Não consegui entregar'
        : page === 'sort'
          ? 'Ordem das entregas'
          : 'Entrega ' + (index + 1) + ' de ' + active.length;
  const pending = v.route.filter((a) => a.pendingId);
  return (
    <main className="courier-app" aria-busy={busy}>
      {!detail && (
        <header>
          <div className="cr-avatar">
            {name
              .split(' ')
              .slice(0, 2)
              .map((n) => n[0])
              .join('')}
          </div>
          <div className="flex-1">
            <b>{name.split(' ')[0]}</b>
            <small>Entregador · {v.name}</small>
          </div>
          <button className="cr-pill" onClick={() => go(v.shift ? 'shift' : 'home')}>
            <span />
            {v.shift ? (v.shift.closing ? 'Acerto' : 'Em turno') : 'Iniciar'}
          </button>
        </header>
      )}
      <section className="cr-body">
        {busy && (
          <div className="cr-loading" role="status">
            Atualizando…
          </div>
        )}
        {(offline || error) && (
          <button role="alert" className="cr-band" onClick={() => sync()}>
            <TriangleAlert />
            {offline ? 'Sem internet · Tentar de novo' : error + ' · Atualizar'}
          </button>
        )}
        {waiting.map((w) => (
          <section className="cr-card" key={w.id}>
            <b>
              #{w.number} · {w.error || 'Aguardando internet'}
            </b>
            <p>
              {w.body.kind === 'issue'
                ? w.body.reason + ' ' + w.body.note
                : w.body.kind === 'deliver'
                  ? (w.body.method ? methodLabels[w.body.method] : 'Já pago') +
                    ' · ' +
                    money(w.body.tendered ?? w.body.total)
                  : ''}
            </p>
            <button onClick={() => discard(w.id)}>
              {w.error ? 'Remover após conferir' : 'Desfazer'}
            </button>
          </section>
        ))}
        {pending.map((a) => (
          <div className="cr-band cr-paid cr-line" key={a.id}>
            #{a.number} · {a.due! > now ? 'Entregue' : 'Confirmando…'}
            {a.due! > now && (
              <button
                onClick={() => send({ kind: 'undo', orderId: a.id, pendingId: a.pendingId! })}
              >
                Desfazer {Math.ceil((a.due! - now) / 1000)} s
              </button>
            )}
          </div>
        ))}
        {detail && o ? (
          <>
            <div className="cr-title">
              <button aria-label="Voltar" onClick={() => go(page === 'route' ? 'home' : 'route')}>
                <ArrowLeft />
              </button>
              <div>
                <h1>{title}</h1>
                <small>
                  #{o.number} ·{' '}
                  {page === 'receive'
                    ? o.customer?.split(' ')[0]
                    : page === 'problem'
                      ? o.street
                      : 'saiu ' + age(o.out, now)}
                </small>
              </div>
              {page === 'route' && (
                <button aria-label="Organizar rota" onClick={() => go('sort')}>
                  <List />
                </button>
              )}
            </div>
            {page === 'receive' ? (
              <Receive key={o.id + o.version} o={o} send={submit} />
            ) : page === 'problem' ? (
              <Problem key={o.id} o={o} send={submit} />
            ) : page === 'sort' ? (
              active.map((a, i) => (
                <div key={a.id} className="cr-card cr-line">
                  <button onClick={() => go('route', a.id)}>
                    {i + 1}. {a.street}
                  </button>
                  <button aria-label="Subir" disabled={!i || offline} onClick={() => move(i, -1)}>
                    <ArrowUp />
                  </button>
                  <button
                    aria-label="Descer"
                    disabled={i === active.length - 1 || offline}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown />
                  </button>
                </div>
              ))
            ) : (
              <>
                <section className="cr-card cr-address">
                  <small>{o.customer}</small>
                  <h2>{o.street}</h2>
                  <p>{[o.region, o.complement].filter(Boolean).join(' · ')}</p>
                  {o.reference && (
                    <div className="cr-band cr-info">
                      <MapPin />
                      {o.reference}
                    </div>
                  )}
                  <a
                    className="cr-map"
                    target="_blank"
                    rel="noopener noreferrer"
                    href={
                      'https://www.google.com/maps/search/?api=1&query=' +
                      encodeURIComponent(o.map ?? '')
                    }
                  >
                    <Navigation />
                    Abrir no mapa
                  </a>
                  <Contacts order={o} />
                </section>
                <Charge o={o} detail />
                <details className="cr-card">
                  <summary>
                    <ShoppingBag />
                    <div>
                      {o.items.reduce((s, x) => s + x.quantity, 0)} itens no pedido
                      <small>
                        {o.items.map((i) => i.quantity + ' ' + i.productName).join(', ')}
                      </small>
                    </div>
                    <ChevronDown />
                  </summary>
                  {o.items.map((i, n) => (
                    <p key={n}>
                      {i.quantity} × {i.productName}
                    </p>
                  ))}
                  {o.notes && <p>{o.notes}</p>}
                </details>
                {next && (
                  <button className="cr-next" onClick={() => go('route', next.id)}>
                    <CornerDownRight />
                    <div>
                      <small>Depois</small>
                      {next.street} · {next.region}
                    </div>
                  </button>
                )}
                <Dock>
                  <Button
                    onClick={() => {
                      if (!o.arrived && !offline)
                        void send({
                          kind: 'arrive',
                          orderId: o.id,
                          version: o.version,
                          assignedAt: o.assignedAt,
                        });
                      go('receive');
                    }}
                  >
                    <Check />
                    {o.arrived ? 'Continuar entrega' : 'Cheguei'}
                  </Button>
                  <button onClick={() => go('problem')}>Não consegui entregar</button>
                </Dock>
              </>
            )}
          </>
        ) : (
          <>
            {!v.shift ? (
              <section className="cr-card">
                <h2>Iniciar turno</h2>
                {stores.length > 1 && (
                  <select
                    aria-label="Loja"
                    value={v.storeId}
                    onChange={(e) => window.location.assign('?store=' + e.target.value)}
                  >
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}
                <label>
                  Quanto pegou de troco na loja? (R$)
                  <input
                    inputMode="decimal"
                    value={initialCash}
                    onChange={(e) => setCash(e.target.value)}
                  />
                </label>
                <Button
                  className="cr-map"
                  disabled={offline || cents(initialCash) < 0}
                  onClick={() => submit({ kind: 'open', initial: cents(initialCash) })}
                >
                  Iniciar turno
                </Button>
              </section>
            ) : shift ? (
              <Shift v={v} send={send} />
            ) : (
              <>
                {active.length > 0 && (
                  <h3>
                    <Bike />
                    Em andamento
                  </h3>
                )}
                {active.map((a, i) => (
                  <button className="cr-card cr-ready" key={a.id} onClick={() => go('route', a.id)}>
                    <small>
                      Entrega {i + 1} de {active.length} · #{a.number}
                    </small>
                    <b>{a.street}</b>
                    <Charge o={a} />
                  </button>
                ))}
                {v.route
                  .filter((a) => a.issue)
                  .map((a) => (
                    <div key={a.id} className="cr-band">
                      #{a.number} · {a.issue} · Aguardando a loja
                    </div>
                  ))}
                <div className="cr-line">
                  <h3>
                    <PackageCheck />
                    Prontas para sair
                  </h3>
                  {v.ready.length > 0 && <small>Toque para escolher</small>}
                </div>
                {!v.ready.length && <div className="cr-card">Nenhuma entrega pronta agora.</div>}
                {v.ready.map((a) => (
                  <button
                    key={a.id}
                    disabled={offline}
                    className="cr-card cr-ready"
                    aria-pressed={selected.includes(a.id)}
                    onClick={() =>
                      select(
                        selected.includes(a.id)
                          ? selected.filter((x) => x !== a.id)
                          : [...selected, a.id],
                      )
                    }
                  >
                    <div className="cr-head">
                      #{a.number}
                      <small>pronta {age(a.ready, now)}</small>
                      <i>
                        <Check />
                      </i>
                    </div>
                    <b>{a.street}</b>
                    <small>{[a.region, a.customer].filter(Boolean).join(' · ')}</small>
                    <Charge o={a} />
                  </button>
                ))}
                {v.kitchen.length > 0 && (
                  <h3 className="cr-rust">
                    <ChefHat />
                    Ainda na cozinha
                  </h3>
                )}
                {v.kitchen.map((k) => (
                  <div className="cr-card cr-line" key={k.number}>
                    <div>
                      <b>
                        #{k.number} · {k.region}
                      </b>
                      <small>Na cozinha {age(k.since, now)}</small>
                    </div>
                    <Clock />
                  </div>
                ))}
              </>
            )}
            {(shift || !v.shift) && (
              <div className="cr-line">
                <button onClick={() => sound.toggle()}>
                  {sound.enabled ? <Volume2 /> : <VolumeX />}Som{' '}
                  {sound.enabled ? 'ligado' : 'desligado'}
                </button>
                <SignOutButton />
              </div>
            )}
            {sound.error && <p role="alert">{sound.error}</p>}
            <Dock>
              {!shift && chosen.length > 0 && (
                <Button
                  disabled={offline}
                  onClick={() =>
                    submit({
                      kind: 'take',
                      orders: chosen.map(({ id, version }) => ({ id, version })),
                    })
                  }
                >
                  <Bike />
                  Sair com {chosen.length} {chosen.length === 1 ? 'entrega' : 'entregas'}
                </Button>
              )}
              <nav>
                {(['home', 'shift'] as const).map((p, i) => (
                  <button
                    key={p}
                    aria-current={!!shift === !!i ? 'page' : undefined}
                    onClick={() => go(p)}
                  >
                    <span>
                      {i ? <Wallet /> : <Bike />}
                      {!i && v.ready.length > 0 && <i>{v.ready.length}</i>}
                    </span>
                    {i ? 'Meu turno' : 'Entregas'}
                  </button>
                ))}
              </nav>
            </Dock>
          </>
        )}
      </section>
    </main>
  );
}
