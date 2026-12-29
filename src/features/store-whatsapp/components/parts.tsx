'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { qrSvg } from '@/lib/qr/qr-download';

const CLOSE_CLASS = 'min-h-11 min-w-11 shrink-0';

/** `**texto**` em negrito. */
export function RichText({ children }: { children: string }) {
  return children
    .split('**')
    .map((part, index) => (index % 2 ? <strong key={index}>{part}</strong> : part));
}

/** Mensagem com o link destacado, sem virar botão: aqui ele é só leitura. */
export function MessageText({ text, menuUrl }: { text: string; menuUrl: string }) {
  const at = text.indexOf(menuUrl);
  if (at < 0) return <span className="whitespace-pre-line">{text}</span>;
  return (
    <span className="wrap-anywhere whitespace-pre-line">
      {text.slice(0, at)}
      <span className="text-info font-semibold">{menuUrl}</span>
      {text.slice(at + menuUrl.length)}
    </span>
  );
}

/** Só um exemplo de conversa, com as cores do painel. */
export function ChatPreview({
  time,
  question,
  text,
  menuUrl,
}: {
  time: string;
  question: string;
  text: string;
  menuUrl: string;
}) {
  return (
    <section aria-label="Exemplo de conversa">
      <h2 className="text-text-primary mb-2.5 text-base font-bold">O cliente vai ver</h2>
      <div className="space-y-2.5 rounded-xl bg-[#e9e5da] p-4 text-[15px] leading-[1.45]">
        <p className="text-text-secondary text-center text-xs font-semibold">{time}</p>
        <p className="bg-success-light text-text-primary ml-auto w-fit max-w-[88%] rounded-xl px-3 py-2">
          {question}
        </p>
        <p className="bg-surface text-text-primary w-fit max-w-[88%] rounded-xl px-3 py-2">
          <MessageText text={text} menuUrl={menuUrl} />
        </p>
      </div>
    </section>
  );
}

function Panel({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="panel-backdrop bg-tinta/50 fixed inset-0 z-50" />
        <Dialog.Content className="panel-motion bg-surface fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[min(92vw,24rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl p-5 shadow-lg focus:outline-none">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-text-primary text-lg font-bold">{title}</Dialog.Title>
              <Dialog.Description className="text-text-secondary mt-1 text-sm">
                {description}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" className={CLOSE_CLASS} aria-label="Fechar">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Quando o navegador não deixa copiar: o texto já vem selecionado. */
export function ManualCopyDialog({ text, onClose }: { text: string | null; onClose: () => void }) {
  return (
    <Panel
      open={text !== null}
      onClose={onClose}
      title="Copie o texto"
      description="Seu navegador não deixou copiar sozinho. O texto já está selecionado: toque nele e escolha Copiar."
    >
      <textarea
        ref={(element) => {
          if (!element) return;
          element.focus();
          element.setSelectionRange(0, element.value.length);
        }}
        readOnly
        aria-label="Mensagem para copiar"
        value={text ?? ''}
        rows={8}
        className="border-border-strong bg-surface-secondary mt-4 w-full rounded-lg border p-3 text-base leading-relaxed"
      />
    </Panel>
  );
}

export function PhoneQrDialog({ url, onClose }: { url: string | null; onClose: () => void }) {
  const svg = useMemo(() => (url ? qrSvg(url) : ''), [url]);
  return (
    <Panel
      open={url !== null}
      onClose={onClose}
      title="Abrir no celular"
      description="Aponte a câmera do celular da loja para o código. Ele abre esta página; se precisar, entre com o seu acesso."
    >
      <div
        className="mx-auto mt-4 aspect-square w-full max-w-64 rounded-lg bg-white p-2 [&_svg]:h-full [&_svg]:w-full"
        role="img"
        aria-label="QR Code que abre esta página no celular"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    </Panel>
  );
}
