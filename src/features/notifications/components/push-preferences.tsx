'use client';

import {
  Bike,
  Info,
  LockKeyhole,
  Moon,
  QrCode,
  ReceiptText,
  ShoppingBag,
  Megaphone,
  Star,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { Switch } from '@/components/ui/switch';
import {
  PUSH_CATEGORIES,
  type PushCategory,
  type PushPreferences,
} from '@/domain/notifications/push';
import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';

import { savePushPreferenceAction } from '../actions';

const CATEGORY_TEXT: Record<PushCategory, { icon: LucideIcon; title: string; help: string }> = {
  delivery: { icon: Bike, title: 'Problema na entrega', help: 'Quando o entregador avisa' },
  payment: { icon: QrCode, title: 'Pix para confirmar', help: 'Quando o cliente diz que pagou' },
  billing: { icon: ReceiptText, title: 'Faturas', help: 'Fatura nova e vencimento' },
  reviews: { icon: Star, title: 'Avaliações', help: 'Quando um cliente avalia' },
  news: {
    icon: Megaphone,
    title: `Novidades do ${MERCHANT_BRAND_NAME}`,
    help: 'Recursos novos e dicas',
  },
};

function Row({
  icon: Icon,
  title,
  help,
  children,
}: {
  icon: LucideIcon;
  title: string;
  help: string;
  children: ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 px-4 py-3 sm:px-5">
      <Icon className="text-text-primary size-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-text-primary font-semibold">{title}</p>
        <p className="text-text-secondary text-sm">{help}</p>
      </div>
      {children}
    </li>
  );
}

const LIST = 'bg-surface shadow-card divide-border divide-y overflow-hidden rounded-xl';

export function PushPreferencesForm({
  initial,
  categories,
  hasOperationAlerts,
}: {
  initial: PushPreferences;
  /** Só o que esta pessoa recebe no sininho. */
  categories: PushCategory[];
  hasOperationAlerts: boolean;
}) {
  const [preferences, setPreferences] = useState(initial);
  const [saving, setSaving] = useState<ReadonlySet<keyof PushPreferences>>(new Set());

  async function change(key: keyof PushPreferences, enabled: boolean) {
    setPreferences((current) => ({ ...current, [key]: enabled }));
    setSaving((current) => new Set(current).add(key));
    const result = await savePushPreferenceAction({ key, enabled }).catch(() => null);
    if (!result?.success) {
      setPreferences((current) => ({ ...current, [key]: !enabled }));
      toast.error(result?.error.message ?? 'Sem conexão. A escolha não foi salva.');
    }
    setSaving((current) => new Set([...current].filter((item) => item !== key)));
  }

  const toggle = (key: keyof PushPreferences, title: string) => (
    <Switch
      checked={preferences[key]}
      disabled={saving.has(key)}
      aria-label={title}
      onCheckedChange={(enabled) => void change(key, enabled)}
    />
  );

  return (
    <>
      <section aria-labelledby="push-kinds" className="space-y-2">
        <h2 id="push-kinds" className="text-text-primary font-semibold">
          Avisar no celular
        </h2>
        <ul className={LIST}>
          <Row icon={ShoppingBag} title="Pedido novo" help="Repete até alguém abrir">
            <span className="text-success flex shrink-0 items-center gap-1.5 text-sm font-semibold">
              <LockKeyhole className="size-4" aria-hidden="true" />
              Sempre
            </span>
          </Row>
          {PUSH_CATEGORIES.filter((key) => categories.includes(key)).map((key) => {
            const { icon, title, help } = CATEGORY_TEXT[key];
            return (
              <Row key={key} icon={icon} title={title} help={help}>
                {toggle(key, title)}
              </Row>
            );
          })}
        </ul>
      </section>
      <section aria-labelledby="push-hours" className="space-y-2">
        <h2 id="push-hours" className="text-text-primary font-semibold">
          Horário
        </h2>
        <ul className={LIST}>
          <Row
            icon={Moon}
            title="Silenciar com a loja fechada"
            help="O resto espera a loja abrir. Pedido novo e problema na entrega ainda chegam."
          >
            {toggle('muteWhenClosed', 'Silenciar com a loja fechada')}
          </Row>
        </ul>
      </section>
      <div className="text-text-secondary flex gap-2.5 px-1 text-sm">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p>
          Desligar aqui não esconde nada. Tudo continua chegando no sininho.
          {hasOperationAlerts
            ? ' Impressora parada e problema no pagamento online sempre avisam.'
            : null}
        </p>
      </div>
    </>
  );
}
