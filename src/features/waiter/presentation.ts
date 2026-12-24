import {
  BellRing,
  CheckCheck,
  ChefHat,
  Circle,
  Hand,
  Link2,
  ReceiptText,
  Smartphone,
  Users,
  type LucideIcon,
} from 'lucide-react';

import type { WaiterTableState } from '@/domain/waiter-table';

/** Cor, ícone e texto juntos: a situação nunca depende só da cor. */
export const TABLE_STATE: Record<
  WaiterTableState,
  { label: string; icon: LucideIcon; className: string }
> = {
  FREE: {
    label: 'Livre',
    icon: Circle,
    className: 'bg-surface border-border-strong text-text-secondary',
  },
  OCCUPIED: {
    label: 'Ocupada',
    icon: Users,
    className: 'bg-brand-50 border-brand-200! text-brand-800',
  },
  READY: {
    label: 'Pronto',
    icon: BellRing,
    className: 'bg-success border-success! text-white ring-4 ring-success/20',
  },
  BILL: {
    label: 'Conta',
    icon: ReceiptText,
    className: 'bg-[#fae0a0] border-mostarda text-[#4d3600]',
  },
  CALLING: {
    label: 'Chamou',
    icon: Hand,
    className: 'bg-warning border-warning! text-white',
  },
  NEW_ORDER: {
    label: 'Pedido novo',
    icon: Smartphone,
    className: 'bg-info border-info! text-white',
  },
  MERGED: {
    label: 'Junto',
    icon: Link2,
    className: 'bg-surface-tertiary border-border-strong text-text-secondary',
  },
};

export const SERVING_GROUP = {
  READY: { title: 'Pronto para levar', icon: BellRing, tone: 'text-success' },
  KITCHEN: { title: 'Na cozinha', icon: ChefHat, tone: 'text-brand-800' },
  SERVED: { title: 'Já servido', icon: CheckCheck, tone: 'text-text-secondary' },
} as const;

/** "agora", "48 min", "1h10"; vazio antes de o relógio da tela começar. */
export function formatElapsed(since: string | null, now: number) {
  if (!since || !now) return '';
  const minutes = Math.floor((now - Date.parse(since)) / 60_000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return `${Math.floor(hours / 24)} d`;
  return `${hours}h${String(minutes % 60).padStart(2, '0')}`;
}

export function formatSince(since: string | null, now: number) {
  const elapsed = formatElapsed(since, now);
  return !elapsed || elapsed === 'agora' ? elapsed : `há ${elapsed}`;
}

export function peopleLabel(count: number) {
  return count === 1 ? '1 pessoa' : `${count} pessoas`;
}

export function itemsLabel(count: number) {
  return count === 1 ? '1 item' : `${count} itens`;
}
