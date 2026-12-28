'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState, type CSSProperties } from 'react';
import * as Dialog from '@radix-ui/react-dialog';

import { AiMark } from '@/features/ai/components/ai-mark';

import { ASK_ASSISTANT_EVENT } from '@/features/ai/assistant-events';
import { AiStoreChat } from '@/features/ai/components/ai-store-chat';
import { getAssistantQuotaAction } from '@/features/ai/insight-actions';
import { cn } from '@/lib/utils';

/** Telas com barra própria embaixo ou que não devem ter nada por cima. */
const HIDE_BUTTON_ON = [
  '/dashboard/assistant',
  '/dashboard/orders',
  '/dashboard/pos',
  '/dashboard/kds',
];

const DESKTOP_QUERY = '(min-width: 80rem)';

/**
 * No celular, a folha sobe até o topo do teclado: o iPhone não encolhe a tela
 * quando o teclado abre, então seguimos a área visível de verdade.
 */
function useMobileSheetStyle(open: boolean): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties>();

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!open || !viewport) return;
    const update = () => {
      if (window.matchMedia(DESKTOP_QUERY).matches) {
        setStyle(undefined);
        return;
      }
      const keyboardOpen = viewport.height < window.innerHeight * 0.8;
      const gap = keyboardOpen ? 0 : Math.round(viewport.height * 0.06);
      setStyle({
        top: viewport.offsetTop + gap,
        height: viewport.height - gap,
        bottom: 'auto',
      });
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, [open]);

  return open ? style : undefined;
}

/**
 * O assistente em qualquer tela do painel: botão ✨ no canto (no celular,
 * acima da barra de baixo) ou Ctrl+K. Abre por cima da tela atual, sem perder
 * o que o lojista estava fazendo, com sugestões que combinam com a tela.
 */
export function AiAssistantLauncher({
  storeId,
  inHeader = false,
}: {
  storeId: string;
  inHeader?: boolean;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  // Trocar de tela (por um atalho da resposta) fecha o painel.
  const [openedOn, setOpenedOn] = useState(pathname);
  if (openedOn !== pathname) {
    setOpenedOn(pathname);
    if (open) setOpen(false);
    if (pendingQuestion) setPendingQuestion(null);
  }
  const [quota, setQuota] = useState<{ remaining: number; limit: number } | null>(null);

  const sheetStyle = useMobileSheetStyle(open);
  const onAssistantPage = pathname.startsWith('/dashboard/assistant');
  const showButton = !HIDE_BUTTON_ON.some((prefix) => pathname.startsWith(prefix));

  useEffect(() => {
    if (onAssistantPage) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPendingQuestion(null);
        setOpen((current) => !current);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onAssistantPage]);

  useEffect(() => {
    const onAsk = (event: Event) => {
      const question = (event as CustomEvent<string>).detail;
      if (typeof question !== 'string' || !question.trim()) return;
      setPendingQuestion(question);
      setOpen(true);
    };
    window.addEventListener(ASK_ASSISTANT_EVENT, onAsk);
    return () => window.removeEventListener(ASK_ASSISTANT_EVENT, onAsk);
  }, []);

  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next) setPendingQuestion(null);
  }

  // A cota é buscada a cada abertura (pode ter sido usada em outra tela).
  useEffect(() => {
    if (!open) return;
    let active = true;
    void getAssistantQuotaAction()
      .then((result) => {
        if (active && result.success) {
          setQuota({ remaining: result.data.remaining, limit: result.data.limit });
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open]);

  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      {showButton && (
        <Dialog.Trigger asChild>
          <button
            type="button"
            className={cn(
              inHeader
                ? 'overview-button overview-assistant-trigger border-border bg-surface text-text-primary inline-flex items-center gap-2 rounded-lg border'
                : [
                    'ai-launcher bg-garrafa-900 hover:bg-garrafa-800 focus-visible:ring-brand-600 shadow-raised fixed right-4 z-30 inline-flex items-center gap-2 rounded-full text-white transition-[background-color,transform] duration-150 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none active:scale-[0.97]',
                    'bottom-[calc(var(--dashboard-bottom-nav-offset)+1rem)] size-12 justify-center',
                    'xl:right-6 xl:bottom-6 xl:size-auto xl:py-3 xl:pr-4 xl:pl-3.5',
                  ],
            )}
            aria-label="Abrir o assistente de IA"
            aria-keyshortcuts="Control+K Meta+K"
          >
            <AiMark className="size-5" aria-hidden="true" />
            <span
              className={
                inHeader
                  ? 'text-sm font-semibold max-[22rem]:hidden'
                  : 'hidden text-sm font-semibold xl:inline'
              }
            >
              Perguntar à IA
            </span>
            <kbd
              className={
                inHeader
                  ? 'bg-surface-tertiary text-text-secondary hidden rounded-md px-1.5 py-0.5 font-sans text-xs font-semibold xl:inline'
                  : 'hidden rounded bg-white/15 px-1.5 py-0.5 font-sans text-[0.6875rem] font-medium text-white/80 xl:inline'
              }
            >
              Ctrl K
            </kbd>
          </button>
        </Dialog.Trigger>
      )}
      <Dialog.Portal>
        <Dialog.Overlay className="ai-panel-overlay fixed inset-0 z-40 bg-[rgb(20_18_15/0.35)]" />
        <Dialog.Content
          className="ai-panel bg-surface shadow-overlay fixed inset-x-0 bottom-0 z-50 flex h-[94dvh] flex-col overflow-hidden rounded-t-2xl focus:outline-none xl:inset-y-2 xl:right-2 xl:left-auto xl:h-auto xl:w-[27rem] xl:rounded-2xl"
          style={sheetStyle}
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            // No celular, não abre o teclado sozinho; no computador, já digita.
            event.preventDefault();
            if (window.matchMedia(DESKTOP_QUERY).matches) {
              document.getElementById('ai-question-panel')?.focus();
            }
          }}
        >
          <Dialog.Title className="sr-only">Assistente de IA</Dialog.Title>
          <span
            className="bg-border mx-auto mt-2 h-1 w-10 shrink-0 rounded-full xl:hidden"
            aria-hidden="true"
          />
          <AiStoreChat
            storeId={storeId}
            variant="panel"
            initialRemaining={quota?.remaining ?? null}
            initialLimit={quota?.limit}
            currentPath={pathname}
            autoAsk={pendingQuestion}
            onClose={() => changeOpen(false)}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
