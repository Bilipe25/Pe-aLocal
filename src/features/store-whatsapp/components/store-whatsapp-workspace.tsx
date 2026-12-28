'use client';

import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CircleCheck,
  Copy,
  Hand,
  Info,
  ListChecks,
  LoaderCircle,
  Moon,
  Pencil,
  QrCode,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  composeWhatsappMessage,
  sameWhatsappParts,
  WHATSAPP_MESSAGE_MAX_LENGTH,
  whatsappMessageLength,
  type WhatsappMessageKind,
  type WhatsappMessageParts,
  type WhatsappMessageView,
} from '@/domain/store-whatsapp/messages';
import {
  saveStoreWhatsappMessageAction,
  setStoreWhatsappMessageActivatedAction,
} from '@/features/store-whatsapp/actions';
import { WHATSAPP_MESSAGE_INFO, whatsappKindFromSlug } from '@/features/store-whatsapp/guide';
import { copyText } from '@/lib/copy-text';
import { cn } from '@/lib/utils';
import type { StoreWhatsappSetup } from '@/server/services/store-whatsapp.service';

import { MessageEditor } from './message-editor';
import { MessageGuide } from './message-guide';
import { ChatPreview, ManualCopyDialog, MessageText, PhoneQrDialog } from './parts';

type Screen = 'lista' | 'editar' | 'ativar';

const LOOK: Record<WhatsappMessageKind, { icon: LucideIcon; tone: string }> = {
  WELCOME: { icon: Hand, tone: 'bg-brand-100 text-brand-700' },
  CLOSED: { icon: Moon, tone: 'bg-info-light text-info' },
  SHORTCUT: { icon: Zap, tone: 'bg-mostarda-light text-[#7a4a06]' },
};
const BUTTON =
  'h-auto min-h-12 rounded-xl px-2 text-[15px] max-[359px]:gap-1.5 max-[359px]:text-sm sm:px-3 shadow-none [&_svg]:size-[18px]';
const CONNECTION_ERROR = 'Não foi possível salvar. Confira a internet e tente de novo.';

export function StoreWhatsappWorkspace({ setup }: { setup: StoreWhatsappSetup }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const [messages, setMessages] = useState(setup.messages);
  const [drafts, setDrafts] = useState<Partial<Record<WhatsappMessageKind, WhatsappMessageParts>>>(
    {},
  );
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<WhatsappMessageKind | null>(null);
  const [manualCopy, setManualCopy] = useState<string | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const copyTimer = useRef<number | null>(null);
  const panelTitle = useRef<HTMLHeadingElement>(null);
  const screenTitle = useRef<HTMLHeadingElement>(null);

  // Sem escolha, abre a primeira que falta ativar.
  const [firstKind] = useState(
    () => (setup.messages.find((message) => !message.activated) ?? setup.messages[0]!).kind,
  );
  const kind = whatsappKindFromSlug(params.get('mensagem')) ?? firstKind;
  const requested = params.get('tela');
  const screen: Screen = requested === 'editar' || requested === 'ativar' ? requested : 'lista';
  const selected = messages.find((message) => message.kind === kind)!;
  const info = WHATSAPP_MESSAGE_INFO[kind];
  const example = {
    time: info.example.time,
    question:
      (!setup.deliveryEnabled && info.example.questionWithoutDelivery) || info.example.question,
  };
  const activeCount = messages.filter((message) => message.activated).length;

  const parts = drafts[kind] ?? selected.parts;
  const dirty = !sameWhatsappParts(parts, selected.parts);
  const draftText = composeWhatsappMessage(parts, setup.menuUrl);
  const editing = screen === 'editar';
  const heading = editing ? `Editar “${info.title}”` : `Ativar “${info.title}”`;
  const canSave =
    dirty &&
    !busy &&
    whatsappMessageLength(draftText) <= WHATSAPP_MESSAGE_MAX_LENGTH &&
    Boolean(parts.before.trim() || parts.after.trim());

  useEffect(
    () => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const previousScreen = useRef(screen);
  useEffect(() => {
    if (previousScreen.current === screen) return;
    previousScreen.current = screen;
    if (window.matchMedia?.('(min-width: 80rem)').matches) {
      if (editing) panelTitle.current?.focus();
      return;
    }
    window.scrollTo({ top: 0 });
    screenTitle.current?.focus({ preventScroll: true });
  }, [editing, screen]);

  /** O "Voltar" do celular fecha a tela aberta em vez de sair da página. */
  function go(nextKind: WhatsappMessageKind, nextScreen: Screen, replace = false) {
    const query = new URLSearchParams({ mensagem: WHATSAPP_MESSAGE_INFO[nextKind].slug });
    if (nextScreen !== 'lista') query.set('tela', nextScreen);
    const url = `${pathname}?${query}`;
    if (replace) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
  }

  function update(message: WhatsappMessageView) {
    setMessages((current) => current.map((item) => (item.kind === message.kind ? message : item)));
  }

  async function copy(message: WhatsappMessageView) {
    try {
      await copyText(message.text);
      toast.success('Mensagem copiada');
      setCopied(message.kind);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(null), 2_000);
    } catch {
      setManualCopy(message.text);
    }
  }

  async function mark(message: WhatsappMessageView, activated: boolean) {
    setBusy(true);
    try {
      const result = await setStoreWhatsappMessageActivatedAction(
        setup.storeId,
        activated
          ? { kind: message.kind, activated, text: message.text }
          : { kind: message.kind, activated },
      );
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      update(result.data);
      toast.success(activated ? 'Marcada como ativada' : 'Marcação retirada', {
        description: activated
          ? undefined
          : 'Isso não desliga a mensagem no WhatsApp. Lá, desligue pelo aplicativo.',
      });
    } catch {
      toast.error(CONNECTION_ERROR);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    try {
      const result = await saveStoreWhatsappMessageAction(setup.storeId, { kind, ...parts });
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      update(result.data);
      setDrafts((current) => ({ ...current, [kind]: undefined }));
      toast.success('Mensagem salva', {
        description: result.data.activated
          ? 'Copie de novo e atualize no WhatsApp.'
          : 'Agora é só copiar e ativar no WhatsApp.',
      });
      go(kind, 'lista', true);
    } catch {
      toast.error(CONNECTION_ERROR);
    } finally {
      setBusy(false);
    }
  }

  const phoneUrl = (messageKind: WhatsappMessageKind) =>
    `${setup.pageUrl}?mensagem=${WHATSAPP_MESSAGE_INFO[messageKind].slug}&tela=ativar`;

  const saveButton = (
    <Button
      type="button"
      variant="inverse"
      className={cn(BUTTON, 'w-full')}
      disabled={!canSave}
      onClick={() => void save()}
    >
      {busy && <LoaderCircle className="animate-spin" aria-hidden="true" />}
      Salvar mensagem
    </Button>
  );
  const markButton = (
    <Button
      type="button"
      variant="outline"
      className={cn(BUTTON, 'w-full')}
      disabled={busy || selected.warning === 'OLD_NAME'}
      onClick={() => void mark(selected, !selected.activated || selected.warning === 'COPY_AGAIN')}
    >
      {selected.activated && !selected.warning ? (
        'Desmarcar ativação'
      ) : (
        <>
          <Check aria-hidden="true" />
          {selected.activated ? 'Já atualizei no WhatsApp' : 'Já ativei'}
        </>
      )}
    </Button>
  );

  return (
    <div>
      {/* Celular e tablet: a edição e o passo a passo ocupam a tela inteira. */}
      {screen !== 'lista' && (
        <header className="mb-4 flex items-start gap-2 xl:hidden">
          <button
            type="button"
            aria-label="Voltar para WhatsApp da loja"
            onClick={() => go(kind, 'lista')}
            className="text-text-secondary hover:bg-surface focus-visible:ring-brand-600 -ml-2 flex size-11 shrink-0 items-center justify-center rounded-lg focus-visible:ring-2 focus-visible:outline-none"
          >
            <ArrowLeft className="size-5" aria-hidden="true" />
          </button>
          <div className="min-w-0 pt-1">
            <h1
              ref={screenTitle}
              tabIndex={-1}
              className="text-text-primary text-xl font-bold focus:outline-none"
            >
              {heading}
            </h1>
            <p className="text-text-secondary text-sm">
              {editing ? 'Veja como o cliente recebe' : 'Passo a passo'}
            </p>
          </div>
        </header>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,25.5rem)] xl:gap-6">
        <div className={cn('min-w-0', screen !== 'lista' && 'max-xl:hidden')}>
          <header className="mb-5">
            <Link
              href={`/dashboard/stores/${setup.storeId}`}
              className="text-text-secondary hover:text-text-primary focus-visible:ring-brand-600 -ml-1 inline-flex min-h-11 items-center gap-2 rounded-lg px-1 text-[15px] font-medium focus-visible:ring-2 focus-visible:outline-none"
            >
              <ArrowLeft className="size-[18px]" aria-hidden="true" /> Minha loja
            </Link>
            <h1 className="font-display text-text-primary sm:text-title text-[1.75rem] leading-[1.1] font-semibold tracking-[-0.01em]">
              WhatsApp da loja
            </h1>
            <p className="text-text-secondary mt-1.5 text-[15px] leading-snug">
              Respostas automáticas que levam o cliente para o seu cardápio.
            </p>
          </header>

          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="text-text-primary text-[15px] font-bold" role="status">
              {activeCount} de {messages.length} {activeCount === 1 ? 'ativada' : 'ativadas'}
            </p>
            {activeCount < messages.length && (
              <p className="text-text-secondary text-sm">Leva uns 5 minutos</p>
            )}
          </div>
          <div aria-hidden="true" className="mb-4 h-2 overflow-hidden rounded-full bg-[#ddd5ca]">
            <div
              className="bg-success h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${(activeCount / messages.length) * 100}%` }}
            />
          </div>

          <ul className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-1">
            {messages.map((message) => (
              <li key={message.kind} className="min-w-0">
                <MessageCard
                  message={message}
                  menuUrl={setup.menuUrl}
                  selected={message.kind === kind}
                  copied={copied === message.kind}
                  onSelect={() => go(message.kind, 'lista', true)}
                  onCopy={() => void copy(message)}
                  onPhone={() => setQrUrl(phoneUrl(message.kind))}
                  onEdit={() => go(message.kind, 'editar')}
                  onGuide={() => go(message.kind, 'ativar')}
                />
              </li>
            ))}
            <li className="hidden min-w-0 md:max-xl:block">
              <ChatPreview {...example} text={selected.text} menuUrl={setup.menuUrl} />
            </li>
          </ul>

          <p className="bg-info-light mt-4 flex gap-3 rounded-xl p-4 text-[15px] leading-[1.45] text-[#1f4a6b]">
            <Info className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <span>
              Funciona no aplicativo <strong>WhatsApp Business</strong>, que é grátis. O WhatsApp
              comum não tem essas respostas.
            </span>
          </p>
        </div>

        <section
          aria-label={heading}
          className={cn(
            'xl:border-border xl:bg-surface min-w-0 xl:rounded-2xl xl:border xl:p-5',
            screen === 'lista' && 'max-xl:hidden',
          )}
        >
          <h2
            ref={panelTitle}
            tabIndex={-1}
            className="text-text-primary mb-4 hidden text-lg font-bold focus:outline-none xl:block"
          >
            {heading}
          </h2>
          <div className="space-y-5 max-xl:mx-auto max-xl:max-w-2xl">
            <WarningNote message={selected} />
            {editing ? (
              <>
                <MessageEditor
                  title={info.title}
                  parts={parts}
                  menuUrl={setup.menuUrl}
                  disabled={busy}
                  onChange={(next) => setDrafts((current) => ({ ...current, [kind]: next }))}
                  onRestore={() =>
                    setDrafts((current) => ({ ...current, [kind]: selected.originalParts }))
                  }
                />
                <div className="hidden gap-2 xl:grid">
                  {saveButton}
                  <Button
                    type="button"
                    variant="outline"
                    className={BUTTON}
                    disabled={busy}
                    onClick={() => {
                      setDrafts((current) => ({ ...current, [kind]: undefined }));
                      go(kind, 'lista', true);
                    }}
                  >
                    Cancelar
                  </Button>
                </div>
                <p className="text-text-secondary text-sm">
                  Salvar aqui não muda o que já está no WhatsApp.
                </p>
                <ChatPreview {...example} text={draftText} menuUrl={setup.menuUrl} />
              </>
            ) : (
              <>
                <MessageGuide key={kind} kind={kind} storeId={setup.storeId} />
                <div className="hidden xl:block">{markButton}</div>
                <div className="max-xl:hidden">
                  <ChatPreview {...example} text={selected.text} menuUrl={setup.menuUrl} />
                </div>
              </>
            )}
          </div>
          {screen !== 'lista' && (
            <div
              data-store-actions=""
              className="border-border bg-surface sticky bottom-0 z-20 -mx-4 mt-5 border-t px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:mx-auto sm:max-w-2xl sm:rounded-2xl sm:border xl:hidden"
            >
              {editing ? (
                saveButton
              ) : (
                <div className="grid gap-2">
                  <Button
                    type="button"
                    variant="inverse"
                    className={BUTTON}
                    onClick={() => void copy(selected)}
                  >
                    {copied === kind ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                    Copiar mensagem
                  </Button>
                  {markButton}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      <ManualCopyDialog text={manualCopy} onClose={() => setManualCopy(null)} />
      <PhoneQrDialog url={qrUrl} onClose={() => setQrUrl(null)} />
    </div>
  );
}

function WarningNote({ message }: { message: WhatsappMessageView }) {
  const text =
    message.warning === 'OLD_NAME'
      ? 'O nome da loja mudou e este texto ainda usa o antigo. Edite o texto, copie de novo e atualize no WhatsApp.'
      : message.warning === 'COPY_AGAIN'
        ? 'Esta mensagem mudou. Copie de novo e atualize no WhatsApp.'
        : null;
  const fee = message.mentionsDeliveryFee
    ? 'Sua loja não faz entrega, mas o texto fala da taxa. Edite para não confundir o cliente.'
    : null;
  if (!text && !fee) return null;
  return (
    <div className="bg-warning-light flex gap-2.5 rounded-xl p-3 text-sm leading-[1.45] text-[#5c3a05]">
      <AlertTriangle className="mt-0.5 size-[18px] shrink-0" aria-hidden="true" />
      <div className="space-y-1">
        {text && <p>{text}</p>}
        {fee && <p>{fee}</p>}
      </div>
    </div>
  );
}

function MessageCard({
  message,
  menuUrl,
  selected,
  copied,
  onSelect,
  onCopy,
  onPhone,
  onEdit,
  onGuide,
}: {
  message: WhatsappMessageView;
  menuUrl: string;
  selected: boolean;
  copied: boolean;
  onSelect: () => void;
  onCopy: () => void;
  onPhone: () => void;
  onEdit: () => void;
  onGuide: () => void;
}) {
  const info = WHATSAPP_MESSAGE_INFO[message.kind];
  const { icon: Icon, tone } = LOOK[message.kind];
  const outdated = message.warning !== null;
  // Já ativada e em dia: copiar deixa de ser a ação principal.
  const main = message.activated && !outdated ? 'outline' : 'inverse';
  return (
    <article
      aria-label={info.title}
      className={cn(
        'border-border bg-surface relative rounded-2xl border p-4',
        selected && 'xl:border-garrafa-900 xl:ring-garrafa-900 xl:ring-1',
      )}
    >
      <div className="flex items-center gap-3.5">
        <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-xl', tone)}>
          <Icon className="size-[22px]" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-text-primary text-base font-bold">
            <span className="xl:hidden">{info.title}</span>
            {/* No computador o cartão inteiro escolhe a mensagem. */}
            <button
              type="button"
              aria-pressed={selected}
              onClick={onSelect}
              className={cn(
                'focus-visible:after:ring-brand-600 hidden text-left after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 xl:inline',
                selected && 'after:hidden focus-visible:underline',
              )}
            >
              {info.title}
            </button>
          </h2>
          <p className="text-text-secondary text-sm leading-snug">{info.description}</p>
        </div>
        {message.activated && (
          <span
            className={cn(
              'flex shrink-0 items-center gap-1.5 text-sm font-semibold',
              outdated ? 'text-warning' : 'text-success',
            )}
          >
            {outdated ? (
              <AlertTriangle className="size-[18px]" aria-hidden="true" />
            ) : (
              <CircleCheck className="size-[18px]" aria-hidden="true" />
            )}
            {outdated ? 'Atualizar' : 'Ativada'}
          </span>
        )}
      </div>
      <div className={cn('mt-3.5 space-y-3', !selected && 'xl:hidden')}>
        <WarningNote message={message} />
        <p className="bg-surface-secondary text-text-primary rounded-xl px-3.5 py-3 text-[15px] leading-[1.5]">
          <MessageText text={message.text} menuUrl={menuUrl} />
        </p>
        <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
          <Button
            type="button"
            variant={main}
            className={cn(BUTTON, 'hidden xl:inline-flex')}
            onClick={onPhone}
          >
            <QrCode aria-hidden="true" /> Abrir no celular
          </Button>
          <Button type="button" variant={main} className={cn(BUTTON, 'xl:hidden')} onClick={onCopy}>
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copied ? 'Copiada' : 'Copiar'}
          </Button>
          <Button
            type="button"
            variant="outline"
            className={cn(BUTTON, 'hidden xl:inline-flex')}
            onClick={onCopy}
          >
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copied ? 'Copiada' : 'Copiar'}
          </Button>
          <Button
            type="button"
            variant="outline"
            className={cn(BUTTON, 'xl:hidden')}
            onClick={onGuide}
          >
            <ListChecks aria-hidden="true" /> Como ativar
          </Button>
          <Button
            type="button"
            variant="outline"
            className={cn(BUTTON, 'max-xl:text-brand-700 max-xl:col-span-2 max-xl:border-0')}
            onClick={onEdit}
          >
            <Pencil aria-hidden="true" /> Editar texto
          </Button>
        </div>
      </div>
    </article>
  );
}
