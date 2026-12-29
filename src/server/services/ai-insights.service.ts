import 'server-only';

import {
  matchProduct,
  numberMentionedByOwner,
  priceMentionedByOwner,
  type AssistantActionIntent,
  type AssistantActionProposal,
  type AssistantStoreStatus,
} from '@/domain/ai/assistant-actions';
import { businessDate, type StoreSchedule } from '@/features/stores/next-business-day';
import { normalizeMemoryText } from '@/domain/ai/store-memory';
import { formatCurrency } from '@/lib/utils';
import { getDb } from '@/server/database/client';
import { hasTenantPermission, Permission, type TenantAccess } from '@/server/permissions';
import { readCachedAnswer } from '@/server/services/ai-answer-cache.service';
import type { AiTaskContext } from '@/server/services/ai-assistant.service';
import { getCachedStoreFacts } from '@/server/services/ai-store-facts.service';
import { getStoreSchedule } from '@/server/services/store-sales.service';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

// Contexto do assistente da loja (ficha, permissões) e as propostas de ação
// que o dono confirma na tela. Usado pelo chat (streaming) e pelo resumo do dia.

/** Números da loja são do dono e do gerente: atendente não usa o assistente. */
export async function loadInsightContext(
  context?: Awaited<ReturnType<typeof requireActiveStoreContext>>,
  fresh = false,
) {
  const { session, store } =
    context ?? (await requireActiveStoreContext(Permission.VIEW_BASIC_REPORTS));
  const task: AiTaskContext = {
    tenantId: session.tenantId,
    storeId: store.id,
    userId: session.userId,
    timeZone: store.timeZone,
    entitlement: store.entitlement,
  };
  const factsContext = {
    tenantId: session.tenantId,
    storeId: store.id,
    timeZone: store.timeZone,
    schedule: await getStoreSchedule({ tenantId: session.tenantId, storeId: store.id }),
    storeName: store.name,
    operationalSlaEnabled: Boolean(store.entitlement?.operationalSlaEnabled),
    advanced: Boolean(
      store.entitlement?.advancedReportsEnabled &&
      hasTenantPermission(session, Permission.VIEW_REPORTS),
    ),
  };
  const facts = await getCachedStoreFacts(factsContext, fresh);
  const allowed = actionPermissions(session, store.entitlement);
  return { task, facts, allowed, factsContext };
}

export type ActionPermissions = {
  availability: boolean;
  catalog: boolean;
  promotions: boolean;
  storeStatus: boolean;
  operations: boolean;
  coupons: boolean;
  memory: boolean;
};

export function actionPermissions(
  access: TenantAccess,
  entitlement: { combosPromotionsEnabled?: boolean | null } | null | undefined,
): ActionPermissions {
  return {
    availability: hasTenantPermission(access, Permission.MANAGE_PRODUCT_AVAILABILITY),
    catalog: hasTenantPermission(access, Permission.MANAGE_CATALOG),
    promotions: Boolean(
      entitlement?.combosPromotionsEnabled && hasTenantPermission(access, Permission.MANAGE_OFFERS),
    ),
    storeStatus: hasTenantPermission(access, Permission.CHANGE_STORE_STATUS),
    operations: hasTenantPermission(access, Permission.EDIT_STORE_OPERATIONS),
    coupons: hasTenantPermission(access, Permission.MANAGE_COUPONS),
    memory: hasTenantPermission(access, Permission.EDIT_STORE_GENERAL),
  };
}

const NEEDED_PERMISSION: Record<AssistantActionIntent['kind'], keyof ActionPermissions> = {
  PAUSE_PRODUCT: 'availability',
  RESUME_PRODUCT: 'availability',
  CHANGE_PRICE: 'catalog',
  CREATE_PROMOTION: 'promotions',
  PAUSE_CATEGORY: 'catalog',
  RESUME_CATEGORY: 'catalog',
  STORE_STATUS: 'storeStatus',
  DELIVERY_TIME: 'operations',
  CREATE_COUPON: 'coupons',
  REMEMBER: 'memory',
};

const STATUS_LABELS: Record<AssistantStoreStatus, string> = {
  OPEN: 'Aberta',
  CLOSED: 'Fechada',
  PAUSED: 'Pausada',
};

function minutesLabel(minutes: { min: number; max: number }) {
  return minutes.min === minutes.max ? `${minutes.min} min` : `${minutes.min} a ${minutes.max} min`;
}

type Resolution = { proposal: AssistantActionProposal | null; note: string | null };
type Scope = { tenantId: string; storeId: string };

function refuse(note: string): Resolution {
  return { proposal: null, note };
}

async function resolveCategory(intent: AssistantActionIntent, scope: Scope): Promise<Resolution> {
  const categories = await getDb().category.findMany({
    where: { ...scope, archivedAt: null },
    select: {
      id: true,
      name: true,
      version: true,
      isActive: true,
    },
    orderBy: { name: 'asc' },
  });
  const category = matchProduct(intent.target, categories);
  if (!category) {
    return refuse(
      `Não achei uma única categoria chamada "${intent.target}". Confira o nome no Catálogo.`,
    );
  }
  const pausing = intent.kind === 'PAUSE_CATEGORY';
  if (category.isActive !== pausing) return refuse('A categoria já está nesse estado.');
  return {
    proposal: {
      kind: intent.kind,
      targetId: category.id,
      targetName: category.name,
      version: category.version,
      summary:
        (pausing ? 'Ocultar ' : 'Reativar ') +
        category.name +
        ' sem alterar a disponibilidade individual dos produtos.',
      confirmLabel: pausing ? 'Pausar categoria' : 'Voltar categoria',
      before: pausing ? 'No cardápio' : 'Fora do cardápio',
      after: pausing ? 'Fora do cardápio' : 'No cardápio',
      undoable: false,
    },
    note: null,
  };
}

async function resolveStore(intent: AssistantActionIntent, scope: Scope): Promise<Resolution> {
  const store = await getDb().store.findFirst({
    where: { id: scope.storeId, tenantId: scope.tenantId },
    select: {
      id: true,
      name: true,
      status: true,
      configurationVersion: true,
      settings: { select: { estimatedTimeMinMinutes: true, estimatedTimeMaxMinutes: true } },
    },
  });
  if (!store) return refuse('Não achei a loja.');

  if (intent.kind === 'STORE_STATUS' && intent.status) {
    const current = store.status as AssistantStoreStatus;
    if (intent.status === 'OPEN') {
      const { getStoreAvailabilityStateForTenant } =
        await import('@/server/services/store-availability.service');
      const { evaluateEffectiveStoreAvailability } = await import('@/features/stores/availability');
      const { input } = await getStoreAvailabilityStateForTenant(scope.tenantId, store.id);
      const availability = evaluateEffectiveStoreAvailability({ ...input, storeStatus: 'OPEN' });
      if (!availability.acceptingOrders) return refuse(availability.reason);
    }
    if (current === intent.status) {
      return refuse(`A loja já está ${STATUS_LABELS[current].toLocaleLowerCase('pt-BR')}.`);
    }
    const verbs: Record<AssistantStoreStatus, [string, string]> = {
      OPEN: ['Abrir a loja respeitando os horários e as condições de funcionamento.', 'Abrir loja'],
      CLOSED: ['Fechar a loja: o cardápio para de aceitar pedidos.', 'Fechar loja'],
      PAUSED: ['Pausar a loja: novos pedidos param até você reabrir.', 'Pausar loja'],
    };
    return {
      proposal: {
        kind: intent.kind,
        targetId: store.id,
        targetName: 'Loja',
        summary: verbs[intent.status][0],
        confirmLabel: verbs[intent.status][1],
        before: STATUS_LABELS[current],
        after: STATUS_LABELS[intent.status],
        undoable: true,
        configurationVersion: store.configurationVersion,
        previousStatus: current,
        newStatus: intent.status,
      },
      note: null,
    };
  }

  const minutes = intent.minutes!;
  const previous = {
    min: store.settings?.estimatedTimeMinMinutes ?? 30,
    max: store.settings?.estimatedTimeMaxMinutes ?? 50,
  };
  if (previous.min === minutes.min && previous.max === minutes.max) {
    return refuse(`O tempo de entrega já é ${minutesLabel(minutes)}.`);
  }
  return {
    proposal: {
      kind: intent.kind,
      targetId: store.id,
      targetName: 'Tempo de entrega',
      summary: `Mostrar ${minutesLabel(minutes)} como tempo estimado no cardápio.`,
      confirmLabel: 'Mudar tempo',
      before: minutesLabel(previous),
      after: minutesLabel(minutes),
      undoable: true,
      configurationVersion: store.configurationVersion,
      previousMinutes: previous,
      newMinutes: minutes,
    },
    note: null,
  };
}

/**
 * Transforma a etiqueta da IA numa proposta real, ou explica por que não dá.
 * Nada é executado aqui: o dono confirma na tela.
 */
export async function resolveProposal(
  intent: AssistantActionIntent,
  question: string,
  scope: Scope,
  allowed: ActionPermissions,
): Promise<Resolution> {
  if (!allowed[NEEDED_PERMISSION[intent.kind]]) {
    return refuse(
      intent.kind === 'CREATE_PROMOTION'
        ? 'Promoções não estão disponíveis para você neste plano ou perfil.'
        : 'Seu perfil não pode fazer essa alteração pelo painel.',
    );
  }

  switch (intent.kind) {
    case 'REMEMBER': {
      const text = normalizeMemoryText(intent.target);
      if (text.length < 3) return refuse('Diga o que a IA deve lembrar.');
      return {
        proposal: {
          kind: intent.kind,
          targetId: scope.storeId,
          targetName: 'Memória da loja',
          summary: `Guardar na memória da loja: "${text}". A IA passa a considerar isso nas respostas.`,
          confirmLabel: 'Salvar na memória',
          undoable: true,
          memoryText: text,
        },
        note: null,
      };
    }
    case 'PAUSE_CATEGORY':
    case 'RESUME_CATEGORY':
      return resolveCategory(intent, scope);
    case 'STORE_STATUS':
      return resolveStore(intent, scope);
    case 'DELIVERY_TIME': {
      const minutes = intent.minutes;
      if (
        !minutes ||
        !numberMentionedByOwner(
          question.replace(/\b\d+\s*(?:%|ml\b|kg\b|g\b)/gi, ''),
          minutes.min,
        ) ||
        !numberMentionedByOwner(question.replace(/\b\d+\s*(?:%|ml\b|kg\b|g\b)/gi, ''), minutes.max)
      ) {
        return refuse(
          'Para mudar o tempo de entrega, diga os minutos na mensagem (ex.: "tempo de 40 a 60 minutos").',
        );
      }
      return resolveStore(intent, scope);
    }
    case 'CREATE_COUPON': {
      const coupon = intent.coupon!;
      const mentioned =
        coupon.type === 'PERCENTAGE'
          ? [...question.matchAll(/(?<![\w.,])(\d+)\s*%/g)].some(
              (m) => Number(m[1]) === coupon.value,
            )
          : priceMentionedByOwner(question, coupon.value);
      if (!mentioned) {
        return refuse('Para criar o cupom, diga o desconto na mensagem (ex.: "cupom de 10%").');
      }
      const valueLabel =
        coupon.type === 'PERCENTAGE' ? `${coupon.value}%` : formatCurrency(coupon.value);
      const params = new URLSearchParams({
        novo: '1',
        codigo: coupon.code,
        tipo: coupon.type,
        valor: String(coupon.type === 'PERCENTAGE' ? coupon.value : coupon.value / 100),
      });
      return {
        proposal: {
          kind: intent.kind,
          targetId: coupon.code,
          targetName: coupon.code,
          summary: `Criar o cupom ${coupon.code} com ${valueLabel} de desconto. O formulário abre preenchido para você conferir validade e limites.`,
          confirmLabel: 'Abrir cupom',
          undoable: false,
          href: `/dashboard/coupons?${params.toString()}`,
        },
        note: null,
      };
    }
    default:
      return resolveProduct(intent, question, scope);
  }
}

async function resolveProduct(
  intent: AssistantActionIntent,
  question: string,
  scope: Scope,
): Promise<Resolution> {
  const products = await getDb().product.findMany({
    where: { ...scope, archivedAt: null, category: { archivedAt: null } },
    select: {
      id: true,
      name: true,
      basePrice: true,
      version: true,
      isAvailable: true,
      isSoldOut: true,
    },
    orderBy: { name: 'asc' },
  });
  const product = matchProduct(intent.target, products);
  if (!product) {
    return refuse(
      `Não achei um único produto chamado "${intent.target}". Confira o nome no Catálogo.`,
    );
  }

  const current = product.isSoldOut
    ? 'Esgotado'
    : product.isAvailable
      ? 'À venda'
      : 'Fora do cardápio';
  const base = {
    targetId: product.id,
    version: product.version,
    targetName: product.name,
    wasAvailable: product.isAvailable,
    wasSoldOut: product.isSoldOut,
  };
  switch (intent.kind) {
    case 'PAUSE_PRODUCT':
      if (product.isSoldOut || !product.isAvailable) {
        return refuse(`${product.name} já está pausado.`);
      }
      return {
        proposal: {
          ...base,
          kind: intent.kind,
          summary: `Marcar ${product.name} como esgotado. Ele some do pedido até você reativar.`,
          confirmLabel: 'Pausar produto',
          before: current,
          after: 'Esgotado',
          undoable: true,
        },
        note: null,
      };
    case 'RESUME_PRODUCT':
      if (!product.isSoldOut && product.isAvailable) {
        return refuse(`${product.name} já está à venda.`);
      }
      return {
        proposal: {
          ...base,
          kind: intent.kind,
          summary: `Voltar a vender ${product.name} no cardápio.`,
          confirmLabel: 'Voltar a vender',
          before: current,
          after: 'À venda',
          undoable: true,
        },
        note: null,
      };
    case 'CHANGE_PRICE': {
      const price = intent.priceCents;
      if (price === null || !priceMentionedByOwner(question, price)) {
        return refuse(
          'Para mudar o preço, diga o novo valor na mensagem (ex.: "X-Bacon para 32,90").',
        );
      }
      if (price === product.basePrice) {
        return refuse(`${product.name} já custa ${formatCurrency(price)}.`);
      }
      return {
        proposal: {
          ...base,
          kind: intent.kind,
          summary: `Mudar o preço de ${product.name} de ${formatCurrency(product.basePrice)} para ${formatCurrency(price)}.`,
          confirmLabel: 'Mudar preço',
          before: formatCurrency(product.basePrice),
          after: formatCurrency(price),
          undoable: true,
          currentPriceCents: product.basePrice,
          newPriceCents: price,
        },
        note: null,
      };
    }
    default:
      return {
        proposal: {
          ...base,
          kind: 'CREATE_PROMOTION',
          summary: `Criar uma promoção para ${product.name}. O formulário abre com o produto escolhido para você definir o preço e os dias.`,
          confirmLabel: 'Abrir promoção',
          undoable: false,
          href: `/dashboard/offers/new/promotion?products=${product.id}`,
        },
        note: null,
      };
  }
}

/** O resumo do dia fica guardado com o dia da loja na chave. */
export function dailySummaryKey(localDate: string, advanced: boolean) {
  return `insights.daily-summary-v2:${advanced ? 'advanced' : 'basic'}:${localDate}`;
}

/** Resumo já feito hoje (aparece sozinho no painel, sem gastar IA). */
export async function readSavedDailySummary(
  storeId: string,
  schedule: StoreSchedule,
  advanced: boolean,
  now = new Date(),
) {
  const saved = await readCachedAnswer(
    storeId,
    dailySummaryKey(businessDate(schedule, now), advanced),
    now,
  );
  return saved ? { text: saved.text, generatedAt: saved.createdAt.toISOString() } : null;
}
