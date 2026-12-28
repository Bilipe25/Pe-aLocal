import { parseChangeForCents } from '@/lib/storefront/checkout-change';
import { formatCurrency } from '@/lib/utils';
import type { ActionResult } from '@/server/errors';
import type { CheckoutQuoteIssueDto } from '@/types/storefront';

export const POS_NETWORK_ERROR_CODE = 'NETWORK_ERROR';
export const POS_NETWORK_ERROR_MESSAGE =
  'Sem conexão com o servidor. Confira a internet e tente de novo.';

/**
 * Lê um valor em reais digitado no PDV ("50", "50,00", "50.00", "1.250,00",
 * "R$ 10,5") e devolve centavos. Ponto seguido de 1 ou 2 dígitos é a vírgula
 * de quem usa teclado numérico de tablet, não milhar: "50.00" é R$ 50,00.
 * Retorna undefined quando vazio, ilegível ou zero.
 */
export function parsePosMoneyToCents(value: string): number | undefined {
  const cents = parseChangeForCents(value.trim());
  return cents != null && cents > 0 ? cents : undefined;
}

/** Campo preenchido, mas com um valor que não dá para entender. */
export function isInvalidPosMoney(value: string): boolean {
  return value.trim() !== '' && parsePosMoneyToCents(value) === undefined;
}

/** CEP digitado pela metade. Em branco não conta: nem toda loja precisa dele. */
export function isIncompletePostalCode(value: string): boolean {
  return value.trim() !== '' && value.replace(/\D/g, '').length !== 8;
}

/** "1 item", "2 itens". */
export function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Motivos que travam o pedido, sem os que já aparecem no próprio item. */
export function posBlockingMessages(
  issues: CheckoutQuoteIssueDto[],
  missingForMinimum = 0,
): string[] {
  const messages = issues
    .filter((issue) => !(issue.code === 'OPTION_UNAVAILABLE' && issue.lineId))
    .map((issue) =>
      issue.code === 'MIN_ORDER_NOT_REACHED' && missingForMinimum > 0
        ? `Faltam ${formatCurrency(missingForMinimum)} para o pedido mínimo.`
        : issue.message,
    );
  return [...new Set(messages)];
}

export function isPosNetworkError(result: ActionResult<unknown>): boolean {
  return !result.success && result.error.code === POS_NETWORK_ERROR_CODE;
}

/**
 * Uma Server Action que não chega ao servidor (sem internet, servidor fora do
 * ar) rejeita a promessa em vez de devolver um resultado. Aqui ela vira um
 * resultado de erro comum, para a tela nunca ficar presa em "carregando".
 */
export function withNetworkGuard<Args extends unknown[], T>(
  action: (...args: Args) => Promise<ActionResult<T>>,
): (...args: Args) => Promise<ActionResult<T>> {
  return async (...args) => {
    try {
      return await action(...args);
    } catch (error) {
      console.warn('[POS_ACTION_UNREACHABLE]', {
        error: error instanceof Error ? error.name : 'unknown',
      });
      return {
        success: false,
        error: { code: POS_NETWORK_ERROR_CODE, message: POS_NETWORK_ERROR_MESSAGE },
      };
    }
  };
}

/**
 * JSON com as chaves em ordem alfabética e sem campos `undefined`: o mesmo
 * pedido gera a mesma chave mesmo depois de restaurado da cópia local.
 */
export function stablePosKey(value: unknown): string {
  return JSON.stringify(value, (_key, current: unknown) => {
    if (current && typeof current === 'object' && !Array.isArray(current)) {
      return Object.fromEntries(
        Object.entries(current as Record<string, unknown>)
          .filter(([, entry]) => entry !== undefined)
          .sort(([left], [right]) => left.localeCompare(right)),
      );
    }
    return current;
  });
}
