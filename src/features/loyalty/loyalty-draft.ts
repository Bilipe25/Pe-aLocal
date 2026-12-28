import { loyaltyEarningNote } from '@/features/storefront/benefits';
import { formatCurrency } from '@/lib/utils';
import {
  loyaltyProgramInputSchema,
  type LoyaltyRewardType,
  type ParsedLoyaltyProgramInput,
} from '@/schemas/loyalty';

function centsToInput(value: number | null | undefined) {
  return value == null ? '' : (value / 100).toFixed(2).replace('.', ',');
}

function inputToCents(value: string) {
  const compact = value.trim().replace(/\s/g, '');
  if (!compact) return null;
  const normalized = compact.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(?:\.\d{0,2})?$/u.test(normalized)) return null;
  const number = Number(normalized);
  return Number.isFinite(number) ? Math.round(number * 100) : null;
}

function inputToPercentage(value: string) {
  const number = Number(value.trim().replace(',', '.'));
  return Number.isFinite(number) ? number : null;
}

export type LoyaltyProgramView = {
  requiredOrders: number;
  rewardType: LoyaltyRewardType;
  rewardValue: number | null;
  percentageBasisPoints: number | null;
  maximumDiscountValue: number | null;
  freeProductId: string | null;
  freeProductNameSnapshot: string | null;
  validityDays: number | null;
  minimumOrderValue: number;
  minimumEarningValue: number;
  counterRedemptionEnabled: boolean;
  dineInEarningEnabled: boolean;
  isActive: boolean;
};

export type LoyaltyProductOption = {
  id: string;
  name: string;
  basePrice: number;
  isSoldOut: boolean;
};

/** Regra como o dono a preenche: textos nos campos, centavos só ao enviar. */
export type LoyaltyDraft = {
  requiredOrders: number;
  rewardType: LoyaltyRewardType;
  rewardValue: string;
  percentage: string;
  maximumDiscount: string;
  freeProductId: string;
  minimumOrderValue: string;
  minimumEarningValue: string;
  validityDays: 30 | 60 | 90 | null;
  counterRedemptionEnabled: boolean;
  dineInEarningEnabled: boolean;
  isActive: boolean;
};

export type LoyaltyFieldErrors = Record<string, string[]>;

export function draftFromProgram(
  initial: LoyaltyProgramView | null,
  advancedEnabled: boolean,
): LoyaltyDraft {
  const validity = initial?.validityDays;
  return {
    requiredOrders: initial?.requiredOrders ?? 5,
    rewardType: advancedEnabled ? (initial?.rewardType ?? 'FIXED_DISCOUNT') : 'FIXED_DISCOUNT',
    rewardValue: centsToInput(initial?.rewardValue ?? 1000),
    percentage: String((initial?.percentageBasisPoints ?? 1500) / 100).replace('.', ','),
    maximumDiscount: centsToInput(initial?.maximumDiscountValue),
    freeProductId: initial?.freeProductId ?? '',
    minimumOrderValue: centsToInput(initial?.minimumOrderValue ?? 3000),
    minimumEarningValue: centsToInput(initial?.minimumEarningValue || null),
    validityDays:
      advancedEnabled &&
      (validity === 30 || validity === 60 || validity === 90 || validity === null)
        ? validity
        : advancedEnabled
          ? 30
          : null,
    counterRedemptionEnabled: initial?.counterRedemptionEnabled ?? false,
    dineInEarningEnabled: initial?.dineInEarningEnabled ?? false,
    isActive: initial?.isActive ?? false,
  };
}

export function rewardSummary(draft: LoyaltyDraft, products: LoyaltyProductOption[]) {
  if (draft.rewardType === 'FIXED_DISCOUNT') {
    const value = inputToCents(draft.rewardValue);
    return value == null ? 'um desconto a definir' : `${formatCurrency(value)} de desconto`;
  }
  if (draft.rewardType === 'PERCENT_DISCOUNT') {
    const percentage = inputToPercentage(draft.percentage);
    const maximum = inputToCents(draft.maximumDiscount);
    return percentage == null
      ? 'um desconto a definir'
      : `${String(percentage).replace('.', ',')}% de desconto${maximum == null ? '' : `, até ${formatCurrency(maximum)}`}`;
  }
  const product = products.find((candidate) => candidate.id === draft.freeProductId);
  return product ? `${product.name} grátis` : 'um produto grátis';
}

export function buildInput(
  draft: LoyaltyDraft,
  advancedEnabled: boolean,
): ParsedLoyaltyProgramInput {
  const rewardValue = inputToCents(draft.rewardValue);
  const percentage = inputToPercentage(draft.percentage);
  const maximumDiscount = inputToCents(draft.maximumDiscount);
  const minimumOrderValue = inputToCents(draft.minimumOrderValue);
  return {
    requiredOrders: draft.requiredOrders,
    rewardType: draft.rewardType,
    rewardValue: draft.rewardType === 'FIXED_DISCOUNT' ? (rewardValue ?? -1) : null,
    percentageBasisPoints:
      draft.rewardType === 'PERCENT_DISCOUNT' ? Math.round((percentage ?? 0) * 100) : null,
    maximumDiscountValue:
      draft.rewardType === 'PERCENT_DISCOUNT' && draft.maximumDiscount.trim()
        ? (maximumDiscount ?? -1)
        : null,
    freeProductId: draft.rewardType === 'FREE_PRODUCT' ? draft.freeProductId || null : null,
    validityDays: advancedEnabled ? draft.validityDays : null,
    minimumOrderValue: minimumOrderValue ?? -1,
    minimumEarningValue: draft.minimumEarningValue.trim()
      ? (inputToCents(draft.minimumEarningValue) ?? -1)
      : 0,
    counterRedemptionEnabled: draft.counterRedemptionEnabled,
    dineInEarningEnabled: draft.dineInEarningEnabled,
    isActive: draft.isActive,
  };
}

export function validateDraft(
  draft: LoyaltyDraft,
  advancedEnabled: boolean,
  products: LoyaltyProductOption[],
) {
  const parsed = loyaltyProgramInputSchema.safeParse(buildInput(draft, advancedEnabled));
  const errors: LoyaltyFieldErrors = {};
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = issue.path.join('.');
      if (!field) continue;
      errors[field] = [...(errors[field] ?? []), issue.message];
    }
  }
  if (inputToCents(draft.minimumOrderValue) == null) {
    errors.minimumOrderValue = ['Informe um pedido mínimo válido, usando reais e centavos.'];
  }
  if (draft.minimumEarningValue.trim() && inputToCents(draft.minimumEarningValue) == null) {
    errors.minimumEarningValue = ['Informe um valor válido, usando reais e centavos.'];
  }
  if (draft.rewardType === 'FIXED_DISCOUNT' && inputToCents(draft.rewardValue) == null) {
    errors.rewardValue = ['Informe o valor do desconto usando reais e centavos.'];
  }
  if (draft.rewardType === 'PERCENT_DISCOUNT' && inputToPercentage(draft.percentage) == null) {
    errors.percentageBasisPoints = ['Informe uma porcentagem válida entre 1% e 50%.'];
  }
  if (
    draft.rewardType === 'PERCENT_DISCOUNT' &&
    draft.maximumDiscount.trim() &&
    inputToCents(draft.maximumDiscount) == null
  ) {
    errors.maximumDiscountValue = ['Informe um limite válido usando reais e centavos.'];
  }
  const selectedProduct = products.find((product) => product.id === draft.freeProductId);
  const productReady = selectedProduct && !selectedProduct.isSoldOut;
  if (draft.rewardType === 'FREE_PRODUCT' && draft.freeProductId && !productReady) {
    errors.freeProductId = ['Escolha um produto disponível para salvar.'];
  }
  return errors;
}

/** Onde e até quando o prêmio pode ser usado, na voz de quem lê: `Use` ou `Usa`. */
export function usageSummary(
  verb: 'Use' | 'Usa',
  minimumOrderValue: number | null,
  validityDays: number | null,
) {
  const where =
    minimumOrderValue && minimumOrderValue > 0
      ? `em pedidos a partir de ${formatCurrency(minimumOrderValue)}`
      : 'em qualquer pedido';
  return validityDays
    ? `${verb} ${where}, por ${validityDays} dias.`
    : `${verb} ${where}. Sem prazo para usar.`;
}

export function draftPreview(draft: LoyaltyDraft, products: LoyaltyProductOption[]) {
  return {
    promise: `A cada ${draft.requiredOrders} pedidos, você ganha ${rewardSummary(draft, products)}.`,
    usage: usageSummary('Use', inputToCents(draft.minimumOrderValue), draft.validityDays),
    earning: loyaltyEarningNote(inputToCents(draft.minimumEarningValue)),
  };
}

/** Valor de um prêmio em centavos. Em porcentagem, depende do pedido em que ele é usado. */
function prizeValue(
  draft: LoyaltyDraft,
  products: LoyaltyProductOption[],
  averageOrderValue: number | null,
) {
  if (draft.rewardType === 'FIXED_DISCOUNT') return inputToCents(draft.rewardValue);
  if (draft.rewardType === 'FREE_PRODUCT') {
    return products.find((product) => product.id === draft.freeProductId)?.basePrice ?? null;
  }
  const percentage = inputToPercentage(draft.percentage);
  const maximum = inputToCents(draft.maximumDiscount);
  if (!percentage || averageOrderValue == null) return maximum;
  const orderValue = Math.max(averageOrderValue, inputToCents(draft.minimumOrderValue) ?? 0);
  const discount = Math.floor((orderValue * percentage) / 100);
  return maximum == null ? discount : Math.min(discount, maximum);
}

/**
 * Quanto o prêmio pesa nas vendas a quem participa. Sem pedido médio confiável, diz só o
 * valor. O produto grátis entra pelo preço do cardápio: a loja não cadastra o custo dele.
 */
export function draftCost(
  draft: LoyaltyDraft,
  products: LoyaltyProductOption[],
  averageOrderValue: number | null,
) {
  const prize = prizeValue(draft, products, averageOrderValue);
  if (!prize) return null;
  const upTo = draft.rewardType === 'PERCENT_DISCOUNT' && averageOrderValue == null ? 'até ' : '';
  const menuPrice = draft.rewardType === 'FREE_PRODUCT' ? ', pelo preço do cardápio,' : '';
  const prizeText = `Um prêmio de ${upTo}${formatCurrency(prize)}${menuPrice}`;
  if (averageOrderValue == null) {
    return { headline: `${prizeText} a cada ${draft.requiredOrders} pedidos`, detail: null };
  }
  // Pedido abaixo do mínimo não conta, então os que contam valem pelo menos o mínimo.
  const minimumEarning = inputToCents(draft.minimumEarningValue) ?? 0;
  const orderValue = Math.max(averageOrderValue, minimumEarning);
  const sales = orderValue * draft.requiredOrders;
  const share = (prize / sales) * 100;
  const basis =
    minimumEarning > averageOrderValue
      ? `pedidos de ${formatCurrency(minimumEarning)}, o mínimo para contar.`
      : `o pedido médio da loja, ${formatCurrency(averageOrderValue)}.`;
  return {
    headline: `${share < 1 ? 'Menos de 1%' : `Cerca de ${Math.round(share)}%`} das vendas a quem participa`,
    detail: `${prizeText} a cada ${formatCurrency(sales)} em pedidos. Conta feita com ${basis}`,
  };
}

/** A regra publicada, com o nome do produto guardado nela. */
export function programSummary(program: LoyaltyProgramView) {
  const reward =
    program.rewardType === 'FIXED_DISCOUNT'
      ? `${formatCurrency(program.rewardValue ?? 0)} de desconto`
      : program.rewardType === 'PERCENT_DISCOUNT'
        ? `${String((program.percentageBasisPoints ?? 0) / 100).replace('.', ',')}% de desconto${
            program.maximumDiscountValue == null
              ? ''
              : `, até ${formatCurrency(program.maximumDiscountValue)}`
          }`
        : `${program.freeProductNameSnapshot ?? 'um produto'} grátis`;
  return {
    promise: `A cada ${program.requiredOrders} pedidos, o cliente ganha ${reward}`,
    usage: usageSummary('Usa', program.minimumOrderValue, program.validityDays),
    earning: program.minimumEarningValue
      ? `Só contam pedidos a partir de ${formatCurrency(program.minimumEarningValue)} em itens.`
      : null,
  };
}

export type LoyaltyPreset = 'FIXED' | 'PRODUCT' | 'PERCENT';

export function presetDraft(preset: LoyaltyPreset, advancedEnabled: boolean): LoyaltyDraft {
  const base = draftFromProgram(null, advancedEnabled);
  if (preset === 'PRODUCT') return { ...base, rewardType: 'FREE_PRODUCT' };
  if (preset === 'PERCENT') {
    return {
      ...base,
      requiredOrders: 8,
      rewardType: 'PERCENT_DISCOUNT',
      percentage: '15',
      maximumDiscount: '20,00',
      minimumOrderValue: '40,00',
      validityDays: 60,
    };
  }
  return base;
}

/** Falha sem resposta do servidor: o que foi preenchido continua na tela. */
export function connectionError(action: string) {
  return typeof navigator !== 'undefined' && navigator.onLine === false
    ? { title: `Sem internet. ${action}`, detail: 'Tente de novo quando a conexão voltar.' }
    : { title: 'A loja não respondeu.', detail: 'Confira a internet e tente de novo.' };
}
