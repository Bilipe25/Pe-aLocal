/**
 * Assistente de configuração da loja: ordem dos passos e situação de cada um.
 *
 * Os passos apontam para as telas de configuração que já existem. A situação
 * vem da verificação de prontidão (`evaluateStoreReadiness`), então o
 * assistente nunca diverge do que bloqueia a abertura da loja.
 */

export type SetupStepKey =
  | 'general'
  | 'address'
  | 'hours'
  | 'operations'
  | 'payments'
  | 'delivery'
  | 'catalog'
  | 'appearance'
  | 'open';

export interface SetupStepDefinition {
  key: SetupStepKey;
  title: string;
  description: string;
  /** Caminho da tela do passo. `:storeId` é trocado pelo id da loja. */
  path: string;
  /** Códigos de prontidão que, presentes, deixam o passo pendente. */
  issueCodes: readonly string[];
  optional?: boolean;
}

export const SETUP_STEPS: readonly SetupStepDefinition[] = [
  {
    key: 'general',
    title: 'Dados da loja',
    description: 'Nome, endereço do cardápio, descrição e WhatsApp.',
    path: '/dashboard/stores/:storeId/general',
    issueCodes: ['ESSENTIAL_DATA_MISSING', 'TENANT_NOT_ACTIVE', 'STORE_INACTIVE'],
  },
  {
    key: 'address',
    title: 'Endereço',
    description: 'Onde fica a loja, para retirada e para calcular a entrega.',
    path: '/dashboard/stores/:storeId/address',
    issueCodes: ['ADDRESS_REQUIRED'],
  },
  {
    key: 'hours',
    title: 'Horários',
    description: 'Dias e horários em que você recebe pedidos.',
    path: '/dashboard/stores/:storeId/hours',
    issueCodes: ['OPENING_HOURS_REQUIRED', 'OPENING_HOURS_INVALID', 'TIMEZONE_INVALID'],
  },
  {
    key: 'operations',
    title: 'Entrega, retirada e pagamento',
    description: 'Como o cliente recebe o pedido e como ele paga.',
    path: '/dashboard/stores/:storeId/operations',
    issueCodes: ['MODALITY_REQUIRED', 'PAYMENT_METHOD_REQUIRED'],
  },
  {
    key: 'payments',
    title: 'Chave Pix',
    description: 'Necessária se você aceita Pix.',
    path: '/dashboard/stores/:storeId/payments',
    issueCodes: ['PIX_CONFIGURATION_INVALID'],
    optional: true,
  },
  {
    key: 'delivery',
    title: 'Área de entrega',
    description: 'Faixas de CEP atendidas e taxa de cada uma.',
    path: '/dashboard/delivery',
    issueCodes: ['DELIVERY_ZONE_REQUIRED'],
    optional: true,
  },
  {
    key: 'catalog',
    title: 'Cardápio',
    description: 'Categorias e produtos com preço.',
    path: '/dashboard/catalog',
    issueCodes: ['CATALOG_REQUIRED'],
  },
  {
    key: 'appearance',
    title: 'Logo e capa',
    description: 'A cara da sua loja: logo, capa e cores.',
    path: '/dashboard/stores/:storeId/appearance',
    issueCodes: ['BRAND_IMAGE_MISSING'],
    optional: true,
  },
  {
    key: 'open',
    title: 'Abrir a loja',
    description: 'Ligue o recebimento de pedidos e divulgue o link.',
    path: '/dashboard/stores/:storeId',
    issueCodes: [],
  },
];

export const SETUP_QUERY_PARAM = 'setup';

export function setupStepHref(step: SetupStepDefinition, storeId: string) {
  return `${step.path.replace(':storeId', encodeURIComponent(storeId))}?${SETUP_QUERY_PARAM}=1`;
}

export function setupAssistantHref(storeId: string) {
  return `/dashboard/stores/${encodeURIComponent(storeId)}/setup`;
}

export interface SetupStepState extends SetupStepDefinition {
  href: string;
  done: boolean;
}

export function buildSetupSteps(input: {
  storeId: string;
  /** Códigos de todos os avisos e bloqueios da prontidão. */
  issueCodes: readonly string[];
  blockerCodes?: readonly string[];
  /** Sem bloqueios: a loja pode receber pedidos. */
  isReady: boolean;
  /** Status configurado pelo lojista (OPEN = recebimento ligado). */
  storeOpen: boolean;
}): { steps: SetupStepState[]; completed: number; total: number; next: SetupStepState | null } {
  const pending = new Set(input.issueCodes);
  const steps = SETUP_STEPS.map((step) => ({
    ...step,
    href: setupStepHref(step, input.storeId),
    optional:
      step.optional &&
      !step.issueCodes.some(
        (code) =>
          input.blockerCodes?.includes(code) ||
          (code === 'PIX_CONFIGURATION_INVALID' && pending.has(code)),
      ),
    done:
      step.key === 'open'
        ? input.storeOpen && input.isReady
        : !step.issueCodes.some((code) => pending.has(code)),
  }));
  // Um só número em todo o painel: só as etapas essenciais contam. As opcionais
  // aparecem na lista, mas não deixam o lojista "devendo" no primeiro dia.
  const essential = steps.filter((step) => !step.optional);
  const completed = essential.filter((step) => step.done).length;
  return {
    steps,
    completed,
    total: essential.length,
    next:
      steps.find((step) => !step.done && !step.optional) ??
      steps.find((step) => !step.done) ??
      null,
  };
}

/** Encontra o passo da tela atual (para a barra "Passo X de N"). */
export function findSetupStepIndex(pathname: string, storeId: string | null) {
  return SETUP_STEPS.findIndex((step) => {
    const path = storeId ? step.path.replace(':storeId', storeId) : step.path;
    if (path.includes(':storeId')) return false;
    return pathname === path || pathname === `${path}/`;
  });
}
