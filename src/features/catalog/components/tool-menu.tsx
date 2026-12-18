'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { ChevronDown, type LucideIcon } from 'lucide-react';

import { cn } from '@/lib/utils';

export interface ToolMenuItem {
  key: string;
  label: string;
  description?: string;
  icon: LucideIcon;
  /** Abre uma janela ou faz uma ação; ou `href` para ir a outra tela. */
  onSelect?: () => void;
  href?: string;
}

/**
 * Botão que abre uma lista de ferramentas (menu suspenso). Setas navegam,
 * Esc ou clique fora fecham e o foco volta ao botão.
 */
export function ToolMenu({
  label,
  icon,
  items,
  triggerClassName,
  align = 'left',
}: {
  label: ReactNode;
  icon: ReactNode;
  items: ToolMenuItem[];
  triggerClassName?: string;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLAnchorElement | HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    itemRefs.current[0]?.focus();

    function handlePointerDown(event: PointerEvent) {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (items.length === 0) return null;

  function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
    const refs = itemRefs.current.filter(Boolean);
    const index = refs.indexOf(document.activeElement as HTMLAnchorElement | HTMLButtonElement);
    let next: number | null = null;
    if (event.key === 'ArrowDown') next = (index + 1) % refs.length;
    if (event.key === 'ArrowUp') next = (index - 1 + refs.length) % refs.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = refs.length - 1;
    if (next === null) return;
    event.preventDefault();
    refs[next]?.focus();
  }

  const itemClass =
    'hover:bg-surface-secondary focus-visible:bg-surface-secondary flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left focus-visible:outline-none';

  return (
    <div
      ref={wrapperRef}
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={cn(
          'focus-visible:ring-brand-500 inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none [&_svg]:size-4 [&_svg]:shrink-0',
          triggerClassName,
        )}
      >
        {icon}
        {label}
        <ChevronDown
          className={cn('transition-transform', open && 'rotate-180')}
          aria-hidden="true"
        />
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-orientation="vertical"
          onKeyDown={moveFocus}
          className={cn(
            'border-border bg-surface absolute top-[calc(100%+0.375rem)] z-40 w-72 max-w-[calc(100vw-2rem)] rounded-xl border p-1.5 shadow-lg',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          {items.map((item, index) => {
            const Icon = item.icon;
            const content = (
              <>
                <Icon className="text-brand-600 mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="text-text-primary block text-sm font-medium">{item.label}</span>
                  {item.description ? (
                    <span className="text-text-secondary mt-0.5 block text-xs leading-snug">
                      {item.description}
                    </span>
                  ) : null}
                </span>
              </>
            );
            return item.href ? (
              <Link
                key={item.key}
                ref={(element) => {
                  itemRefs.current[index] = element;
                }}
                href={item.href}
                role="menuitem"
                tabIndex={-1}
                className={itemClass}
                onClick={() => setOpen(false)}
              >
                {content}
              </Link>
            ) : (
              <button
                key={item.key}
                ref={(element) => {
                  itemRefs.current[index] = element;
                }}
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={itemClass}
                onClick={() => {
                  setOpen(false);
                  item.onSelect?.();
                }}
              >
                {content}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
