import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

import { findScreenLinks, parseRichText, type RichInline } from '@/domain/ai/chat-format';
import { cn } from '@/lib/utils';

function Inline({ parts }: { parts: RichInline[] }) {
  return (
    <>
      {parts.map((part, index) =>
        part.bold ? (
          <strong key={index} className="text-text-primary font-semibold">
            {part.text}
          </strong>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

/**
 * Texto da IA com negrito e listas. Nada vira HTML cru: o modelo só controla
 * texto e negrito.
 */
export function AiRichText({ text, className }: { text: string; className?: string }) {
  const blocks = parseRichText(text);
  return (
    <div className={cn('space-y-2', className)}>
      {blocks.map((block, index) =>
        block.type === 'paragraph' ? (
          <p key={index} className="whitespace-pre-line">
            <Inline parts={block.parts} />
          </p>
        ) : (
          <ul key={index} className="space-y-1">
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex} className="flex gap-2">
                <span
                  className="bg-brand-500 mt-[0.55em] size-1.5 shrink-0 rounded-full"
                  aria-hidden="true"
                />
                <span>
                  <Inline parts={item} />
                </span>
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}

/** Botões para as telas que a resposta citou ("na tela Relatórios"). */
export function AiScreenLinks({
  text,
  currentPath,
  onNavigate,
  advanced,
}: {
  text: string;
  currentPath?: string;
  advanced?: boolean;
  onNavigate?: () => void;
}) {
  const links = findScreenLinks(text, currentPath).filter(
    (link) => advanced || link.href !== '/dashboard/reports',
  );
  if (links.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {links.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          onClick={onNavigate}
          className="border-border bg-surface text-brand-700 hover:bg-brand-50 focus-visible:ring-brand-500 inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none"
        >
          Abrir {link.label} <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      ))}
    </div>
  );
}
