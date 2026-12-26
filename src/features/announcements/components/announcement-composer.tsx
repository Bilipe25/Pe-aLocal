'use client';

import { BellRing, Check, Send } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { toFieldErrors, type FieldErrors } from '@/components/admin/admin-form-field';
import { FieldMessage, FormMessage } from '@/components/shared/form-message';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  ANNOUNCEMENT_AUDIENCES,
  ANNOUNCEMENT_MESSAGE_MAX,
  ANNOUNCEMENT_TARGETS,
  ANNOUNCEMENT_TITLE_MAX,
  ANNOUNCEMENT_TYPES,
  formatBrasilia,
  fromBrasilia,
  storeCount,
  toBrasiliaInput,
  type AnnouncementAudience,
  type AnnouncementTargetKey,
  type AnnouncementType,
} from '@/domain/notifications/announcements';
import { AnnouncementBannerView } from '@/features/notifications/components/announcement-banner';
import { NotificationRow } from '@/features/notifications/components/notification-list';
import { cn } from '@/lib/utils';
import type {
  AnnouncementAudienceData,
  AnnouncementDetail,
} from '@/server/services/platform-announcement.service';

import { saveAnnouncementAction } from '../actions';
import { sendTestToThisDevice } from '../send-test';

const HOUR_MS = 60 * 60_000;

function Pills<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
}: {
  legend: string;
  name: string;
  options: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="text-text-primary mb-1.5 text-sm font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="has-focus-visible:ring-brand-600 has-checked:bg-tinta bg-surface-secondary text-text-primary flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold has-checked:text-white has-focus-visible:ring-2 has-focus-visible:ring-offset-2 pointer-coarse:h-11"
          >
            <input
              type="radio"
              className="sr-only"
              name={name}
              value={option.value}
              checked={value === option.value}
              aria-label={
                option.count === undefined ? undefined : `${option.label} ${option.count}`
              }
              onChange={() => onChange(option.value)}
            />
            {option.label}
            {option.count === undefined ? null : (
              <span className="tabular-nums">{option.count}</span>
            )}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function StorePicker({
  stores,
  selected,
  onChange,
  errors,
}: {
  stores: AnnouncementAudienceData['stores'];
  selected: ReadonlySet<string>;
  onChange: (selected: Set<string>) => void;
  errors?: string[];
}) {
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase('pt-BR');
  const shown = stores.filter((store) => store.name.toLocaleLowerCase('pt-BR').includes(query));

  function toggle(id: string) {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    onChange(next);
  }

  return (
    <fieldset className="border-border rounded-xl border p-3">
      <legend className="text-text-primary px-1 text-sm font-semibold">
        Lojas ({selected.size} de {stores.length})
      </legend>
      <Input
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Buscar loja"
        aria-label="Buscar loja"
      />
      <ul className="mt-2 max-h-64 overflow-y-auto">
        {shown.map((store) => (
          <li key={store.id}>
            <label className="hover:bg-surface-secondary flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm">
              <input
                type="checkbox"
                className="accent-brand-600 size-4 shrink-0"
                checked={selected.has(store.id)}
                onChange={() => toggle(store.id)}
              />
              <span className="min-w-0 wrap-anywhere">{store.name}</span>
            </label>
          </li>
        ))}
        {shown.length === 0 ? (
          <li className="text-text-secondary px-2 py-3 text-sm">Nenhuma loja com esse nome.</li>
        ) : null}
      </ul>
      <FieldMessage id="announcement-stores-error" errors={errors} />
    </fieldset>
  );
}

function DeliveryRow({
  title,
  help,
  children,
}: {
  title: string;
  help: string;
  children: ReactNode;
}) {
  return (
    <div className="border-border flex items-center justify-between gap-3 border-b py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="text-text-primary text-sm font-semibold">{title}</p>
        <p className="text-text-secondary text-sm">{help}</p>
      </div>
      {children}
    </div>
  );
}

/** Campos à esquerda; prévia, entrega e envio à direita (embaixo no celular). */
export function AnnouncementComposer({
  audience,
  editing,
  publicVapidKey,
  children,
}: {
  audience: AnnouncementAudienceData;
  /** Nulo: o envio ao celular está desligado neste ambiente. */
  publicVapidKey: string | null;
  editing: AnnouncementDetail | null;
  /** A lista de avisos enviados. */
  children?: ReactNode;
}) {
  const router = useRouter();
  const id = useId();
  const requestKey = useRef<string | null>(null);
  const [type, setType] = useState<AnnouncementType>(editing?.type ?? 'NEWS');
  const [title, setTitle] = useState(editing?.title ?? '');
  const [message, setMessage] = useState(editing?.message ?? '');
  const [target, setTarget] = useState<AnnouncementTargetKey | ''>(editing?.target ?? '');
  const [group, setGroup] = useState<AnnouncementAudience>(editing?.audience ?? 'ALL');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => {
    const active = new Set(audience.stores.map((store) => store.id));
    return new Set(
      editing?.stores.map((store) => store.storeId).filter((storeId) => active.has(storeId)),
    );
  });
  const [when, setWhen] = useState<'now' | 'later'>(editing ? 'later' : 'now');
  const [scheduledFor, setScheduledFor] = useState(
    editing?.scheduledFor ? toBrasiliaInput(editing.scheduledFor) : '',
  );
  const [banner, setBanner] = useState(Boolean(editing?.bannerUntil));
  const [bannerUntil, setBannerUntil] = useState(
    editing?.bannerUntil ? toBrasiliaInput(editing.bannerUntil) : '',
  );
  const [push, setPush] = useState(editing?.pushEnabled ?? false);
  const [test, setTest] = useState<'sending' | { ok: boolean; message: string } | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);

  const counts: Record<AnnouncementAudience, number> = {
    ALL: audience.stores.length,
    TRIAL: audience.trial,
    OVERDUE: audience.overdue,
    CHOSEN: chosen.size,
  };
  const stores = counts[group];
  const scheduledAt = when === 'later' ? fromBrasilia(scheduledFor) : null;
  const preview = {
    title: title.trim() || 'Título do aviso',
    message: message.trim() || 'A mensagem aparece aqui.',
  };

  /** Só o que dá para dizer antes de confirmar; o servidor confere tudo de novo. */
  function review() {
    const found: FieldErrors = {};
    if (!title.trim()) found.title = ['Escreva o título.'];
    if (!message.trim()) found.message = ['Escreva a mensagem.'];
    if (group === 'CHOSEN' && chosen.size === 0) found.storeIds = ['Escolha uma loja.'];
    if (when === 'later') {
      if (!scheduledAt) found.scheduledFor = ['Informe o dia e a hora.'];
      else if (scheduledAt <= new Date()) found.scheduledFor = ['Escolha um horário futuro.'];
    }
    if (banner) {
      const until = fromBrasilia(bannerUntil);
      if (!until) found.bannerUntil = ['Informe até quando a faixa aparece.'];
      else if (until <= (scheduledAt ?? new Date())) {
        found.bannerUntil = ['A faixa precisa acabar depois do envio.'];
      }
    }
    setErrors(found);
    const empty = stores === 0 && when === 'now' && !found.storeIds;
    setFailure(
      empty
        ? 'Nenhuma loja está nesta situação agora.'
        : Object.keys(found).length > 0
          ? 'Revise os campos destacados.'
          : null,
    );
    if (!empty && Object.keys(found).length === 0) setReviewing(true);
  }

  async function sendTest() {
    if (!publicVapidKey) return;
    if (!title.trim() || !message.trim()) {
      setTest({ ok: false, message: 'Escreva o título e a mensagem antes de testar.' });
      return;
    }
    setTest('sending');
    setTest(await sendTestToThisDevice(publicVapidKey, { title, message }));
  }

  async function send() {
    requestKey.current ??= crypto.randomUUID();
    const result = await saveAnnouncementAction({
      id: editing?.id ?? null,
      requestKey: requestKey.current,
      type,
      title,
      message,
      audience: group,
      storeIds: group === 'CHOSEN' ? [...chosen] : [],
      target: target || null,
      scheduledFor: when === 'later' ? scheduledFor : null,
      bannerUntil: banner ? bannerUntil : null,
      pushEnabled: push,
      expectedStores: stores,
    }).catch(() => null);
    if (!result) {
      // A chave continua a mesma: se já tinha chegado, tentar de novo não repete.
      setFailure('Sem conexão. Tente de novo: o aviso não vai repetido.');
      return;
    }
    if (!result.success) {
      setErrors(toFieldErrors(result.error.details));
      setFailure(result.error.message);
      router.refresh();
      return;
    }
    toast.success(when === 'later' ? 'Aviso agendado.' : 'Aviso enviado.');
    requestKey.current = null;
    if (editing) {
      router.push('/admin/announcements');
      return;
    }
    setType('NEWS');
    setTitle('');
    setMessage('');
    setTarget('');
    setGroup('ALL');
    setChosen(new Set());
    setWhen('now');
    setScheduledFor('');
    setPush(false);
    setTest(null);
    setBanner(false);
    setBannerUntil('');
    setErrors({});
    setFailure(null);
  }

  const describedBy = (field: string) => (errors[field] ? `${id}-${field}-error` : undefined);

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr]">
      <section
        aria-label="Conteúdo do aviso"
        className="bg-surface shadow-card min-w-0 space-y-5 rounded-xl p-4 sm:p-6"
      >
        <Pills
          legend="Tipo"
          name={`${id}-type`}
          value={type}
          onChange={setType}
          options={(Object.keys(ANNOUNCEMENT_TYPES) as AnnouncementType[]).map((value) => ({
            value,
            label: ANNOUNCEMENT_TYPES[value].label,
          }))}
        />
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <Label htmlFor={`${id}-title`}>Título</Label>
            <span className="text-text-muted text-xs tabular-nums">
              {title.length}/{ANNOUNCEMENT_TITLE_MAX}
            </span>
          </div>
          <Input
            id={`${id}-title`}
            value={title}
            maxLength={ANNOUNCEMENT_TITLE_MAX}
            autoComplete="off"
            aria-invalid={errors.title ? true : undefined}
            aria-describedby={describedBy('title')}
            onChange={(event) => setTitle(event.target.value)}
          />
          <FieldMessage id={`${id}-title-error`} errors={errors.title} />
        </div>
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <Label htmlFor={`${id}-message`}>Mensagem</Label>
            <span className="text-text-muted text-xs tabular-nums">
              {message.length}/{ANNOUNCEMENT_MESSAGE_MAX}
            </span>
          </div>
          <Textarea
            id={`${id}-message`}
            rows={3}
            value={message}
            maxLength={ANNOUNCEMENT_MESSAGE_MAX}
            aria-invalid={errors.message ? true : undefined}
            aria-describedby={describedBy('message')}
            onChange={(event) => setMessage(event.target.value)}
          />
          <FieldMessage id={`${id}-message-error`} errors={errors.message} />
        </div>
        <Pills
          legend="Para quem"
          name={`${id}-audience`}
          value={group}
          onChange={setGroup}
          options={(Object.keys(ANNOUNCEMENT_AUDIENCES) as AnnouncementAudience[]).map((value) => ({
            value,
            label: ANNOUNCEMENT_AUDIENCES[value].label,
            count: value === 'CHOSEN' ? undefined : counts[value],
          }))}
        />
        {group === 'CHOSEN' ? (
          <StorePicker
            stores={audience.stores}
            selected={chosen}
            onChange={setChosen}
            errors={errors.storeIds}
          />
        ) : null}
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-target`}>Ao tocar, abrir</Label>
            <select
              id={`${id}-target`}
              value={target}
              onChange={(event) => setTarget(event.target.value as AnnouncementTargetKey | '')}
              className="border-border-strong bg-surface text-text-primary focus-visible:border-brand-600 focus-visible:ring-brand-100 h-10 w-full rounded-lg border px-3 text-sm focus-visible:ring-3 focus-visible:outline-none pointer-coarse:min-h-11 pointer-coarse:text-base"
            >
              <option value="">Nada, só informar</option>
              {(Object.keys(ANNOUNCEMENT_TARGETS) as AnnouncementTargetKey[]).map((key) => (
                <option key={key} value={key}>
                  {ANNOUNCEMENT_TARGETS[key].label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-3">
            <Pills
              legend="Quando"
              name={`${id}-when`}
              value={when}
              onChange={setWhen}
              options={[
                { value: 'now', label: 'Agora' },
                { value: 'later', label: 'Agendar' },
              ]}
            />
            {when === 'later' ? (
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-scheduledFor`}>Dia e hora (Brasília)</Label>
                <Input
                  id={`${id}-scheduledFor`}
                  type="datetime-local"
                  value={scheduledFor}
                  aria-invalid={errors.scheduledFor ? true : undefined}
                  aria-describedby={describedBy('scheduledFor')}
                  onChange={(event) => setScheduledFor(event.target.value)}
                />
                <FieldMessage id={`${id}-scheduledFor-error`} errors={errors.scheduledFor} />
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <aside className="bg-surface shadow-card min-w-0 space-y-6 rounded-xl p-4 sm:p-6 lg:row-span-2">
        <section aria-labelledby={`${id}-preview`}>
          <h2 id={`${id}-preview`} className="text-text-primary mb-3 font-semibold">
            Como a loja vai ver
          </h2>
          {/* A mesma linha do sininho, sem clique. */}
          <div inert className="space-y-3">
            <ul className="border-border overflow-hidden rounded-xl border">
              <NotificationRow
                item={{
                  id: 'preview',
                  kind: 'ANNOUNCEMENT',
                  title: preview.title,
                  body: preview.message,
                  occurredAt: '',
                  read: false,
                  resolved: false,
                  needsAction: false,
                  action: null,
                  href: null,
                }}
                when="agora"
              />
            </ul>
            {banner ? (
              <AnnouncementBannerView
                banner={{
                  id: 'preview',
                  type,
                  title: preview.title,
                  message: preview.message,
                  href: target ? '#' : null,
                }}
              />
            ) : null}
          </div>
        </section>

        <section aria-labelledby={`${id}-delivery`}>
          <h2 id={`${id}-delivery`} className="text-text-primary font-semibold">
            Entrega
          </h2>
          <DeliveryRow title="No sininho" help="Sempre">
            <span className="text-success flex shrink-0 items-center gap-1.5 text-sm font-semibold">
              <Check className="size-4" aria-hidden="true" />
              Ligado
            </span>
          </DeliveryRow>
          <DeliveryRow
            title="Também no celular"
            help={
              !publicVapidKey
                ? 'Ainda não ligado neste ambiente'
                : type === 'NEWS'
                  ? 'Só para quem ligou as novidades'
                  : 'Toca mesmo para quem desligou as novidades'
            }
          >
            <Switch
              checked={push}
              disabled={!publicVapidKey && !push}
              onCheckedChange={setPush}
              aria-label="Também no celular"
            />
          </DeliveryRow>
          <DeliveryRow title="Faixa no topo do painel" help="Para algo que ninguém pode perder">
            <Switch
              checked={banner}
              onCheckedChange={setBanner}
              aria-label="Faixa no topo do painel"
            />
          </DeliveryRow>
          {banner ? (
            <div className="mt-1 space-y-1.5">
              <Label htmlFor={`${id}-bannerUntil`}>Faixa até (Brasília)</Label>
              <Input
                id={`${id}-bannerUntil`}
                type="datetime-local"
                value={bannerUntil}
                aria-invalid={errors.bannerUntil ? true : undefined}
                aria-describedby={describedBy('bannerUntil')}
                onChange={(event) => setBannerUntil(event.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                {[
                  { label: '1 dia', hours: 24 },
                  { label: '3 dias', hours: 72 },
                  { label: '7 dias', hours: 168 },
                ].map(({ label, hours }) => (
                  <Button
                    key={label}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setBannerUntil(
                        toBrasiliaInput(
                          new Date((scheduledAt ?? new Date()).getTime() + hours * HOUR_MS),
                        ),
                      )
                    }
                  >
                    {label}
                  </Button>
                ))}
              </div>
              <FieldMessage id={`${id}-bannerUntil-error`} errors={errors.bannerUntil} />
            </div>
          ) : null}
        </section>

        <section aria-labelledby={`${id}-summary`}>
          <h2 id={`${id}-summary`} className="text-text-primary mb-1 font-semibold">
            Resumo
          </h2>
          <dl className="text-sm">
            {[
              ['Lojas', String(stores)],
              ['Quem recebe', 'Dono e gerente'],
              ['Envio', when === 'now' ? 'Agora' : scheduledAt ? formatBrasilia(scheduledAt) : '—'],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 py-1.5">
                <dt className="text-text-primary">{label}</dt>
                <dd className="text-text-secondary text-right">{value}</dd>
              </div>
            ))}
          </dl>
          {when === 'later' && group !== 'CHOSEN' ? (
            <p className="text-text-secondary mt-1 text-sm">
              As lojas são conferidas de novo na hora do envio.
            </p>
          ) : null}
        </section>

        <FormMessage message={failure} />
        <Button type="button" className="h-12 w-full" onClick={review}>
          <Send aria-hidden="true" />
          {when === 'later' ? 'Revisar e agendar' : 'Revisar e enviar'}
        </Button>
        {publicVapidKey ? (
          <div className="-mt-3 space-y-2">
            <Button
              type="button"
              variant="outline"
              className="h-12 w-full"
              disabled={test === 'sending'}
              onClick={() => void sendTest()}
            >
              <BellRing aria-hidden="true" />
              {test === 'sending' ? 'Enviando teste…' : 'Enviar teste para mim'}
            </Button>
            <p
              role="status"
              className={cn(
                'text-center text-sm',
                test && test !== 'sending' && !test.ok ? 'text-error' : 'text-text-secondary',
              )}
            >
              {test && test !== 'sending'
                ? test.message
                : 'Chega só neste aparelho. Nenhuma loja recebe.'}
            </p>
          </div>
        ) : null}
      </aside>

      {children ? <div className="min-w-0">{children}</div> : null}

      <ConfirmDialog
        open={reviewing}
        onOpenChange={setReviewing}
        title={`${when === 'later' ? 'Agendar' : 'Enviar'} para ${storeCount(stores)}?`}
        description={[
          `“${title.trim()}”.`,
          scheduledAt ? `Envio em ${formatBrasilia(scheduledAt)}, horário de Brasília.` : null,
          `${ANNOUNCEMENT_AUDIENCES[group].description}, para dono e gerente.`,
          push ? 'Também toca no celular.' : null,
          banner ? 'Também aparece na faixa do topo.' : null,
        ]
          .filter(Boolean)
          .join(' ')}
        confirmLabel={when === 'later' ? 'Agendar aviso' : 'Enviar aviso'}
        pendingLabel={when === 'later' ? 'Agendando…' : 'Enviando…'}
        cancelLabel="Voltar"
        onConfirm={send}
      />
    </div>
  );
}
