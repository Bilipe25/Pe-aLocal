'use server';

import { parseMercadoPagoDeviceSessionId } from '@/lib/mercado-pago/device-session';

import { cookies, headers } from 'next/headers';

import type { EffectiveStoreAvailabilityState } from '@/features/stores/availability';
import { normalizePhone } from '@/lib/brazil';
import { createStepTimer } from '@/lib/step-timer';
import { diningTableTokenFingerprint } from '@/domain/dining-tables';
import { MERCADO_PAGO_SANDBOX_PIX_EMAIL_MESSAGE } from '@/lib/mercado-pago/sandbox';
import { triggerNewOrder, triggerPaymentUpdated } from '@/lib/pusher/server';
import { checkoutSchema, dineInCheckoutSchema } from '@/schemas/checkout';
import { getDb } from '@/server/database/client';
import {
  actionError,
  actionSuccess,
  BusinessRuleError,
  CheckoutError,
  DomainError,
  RateLimitError,
  ValidationError,
  type ActionResult,
} from '@/server/errors';
import { getRateLimiter, RATE_LIMITS } from '@/server/rate-limit';
import { createOrder } from '@/server/repositories/order.repository';
import { isDeployedRuntime } from '@/server/runtime-environment';
import { getEffectiveStoreAvailabilityForTenant } from '@/server/services/store-availability.service';
import { getDiningVisit } from '@/server/services/dining-table-session.service';
import { resolveDiningTableContext } from '@/server/services/dining-table.service';
import { dispatchCommittedOrderEvents } from '@/server/services/order-event-dispatch.service';
import {
  ensureMercadoPagoPixCreated,
  getMercadoPagoPaymentPresentation,
} from '@/server/services/mercado-pago-payment.service';
import { reportCustomerPixPayment } from '@/server/services/order-payment.service';
import { getRecognitionCookieName } from '@/server/services/customer-recognition.service';
import {
  createStorefrontDeviceToken,
  getStorefrontDeviceCookieName,
  hashStorefrontDeviceToken,
  isStorefrontDeviceToken,
  storefrontDeviceCookieOptions,
} from '@/server/services/customer-device-recognition.service';
import {
  CONSUMER_SESSION_COOKIE,
  hashConsumerSecret,
  isConsumerSecret,
} from '@/server/services/consumer-auth.service';

import { reportPixPaymentInputSchema } from './schemas';

export interface CreateOrderData {
  publicToken: string;
  orderNumber: number;
  paymentReportToken: string | null;
  onlinePayment: boolean;
  onlinePaymentState: 'READY' | 'PENDING' | null;
  diningSessionPublicToken: string | null;
}

interface ReportPixPaymentData {
  paymentStatus: 'CUSTOMER_REPORTED_PAID' | 'PAID';
  version: number;
  notificationPending: boolean;
}

interface CheckoutAvailabilityData {
  acceptingOrders: boolean;
  state: EffectiveStoreAvailabilityState;
  reason: string;
  nextTransitionAt: string | null;
}

/**
 * Preflight público para atualizar a UX do checkout. A cotação e a criação
 * repetem esta validação e continuam sendo as fontes autoritativas.
 */
export async function getCheckoutAvailabilityAction(
  storeSlug: string,
): Promise<ActionResult<CheckoutAvailabilityData>> {
  try {
    const store = await getDb().store.findUnique({
      where: { slug: storeSlug },
      select: { id: true, tenantId: true },
    });
    if (!store) throw new BusinessRuleError('Loja não encontrada');

    const availability = await getEffectiveStoreAvailabilityForTenant(store.tenantId, store.id);
    return actionSuccess({
      acceptingOrders: availability.acceptingOrders,
      state: availability.state,
      reason: availability.reason,
      nextTransitionAt: availability.nextTransitionAt?.toISOString() ?? null,
    });
  } catch (error) {
    return actionError(error);
  }
}

async function sha256Hex(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function getClientAddress(requestHeaders: Headers) {
  const forwardedFor =
    requestHeaders.get('cf-connecting-ip') ?? requestHeaders.get('x-forwarded-for');
  return forwardedFor?.split(',')[0]?.trim() || 'unknown';
}

export async function reportPixPaymentAction(
  rawInput: unknown,
): Promise<ActionResult<ReportPixPaymentData>> {
  try {
    const parsed = reportPixPaymentInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError('O código para informar o pagamento é inválido.');
    }
    const requestHeaders = await headers();
    const clientAddress = getClientAddress(requestHeaders);
    const limiter = getRateLimiter();
    const ipRateLimit = await limiter.check({
      identifier: `report-payment:ip:${clientAddress}`,
      ...RATE_LIMITS.reportPayment,
      strict: true,
    });
    const tokenRateLimit = await limiter.check({
      identifier: `report-payment:${await sha256Hex(parsed.data.reportToken)}`,
      ...RATE_LIMITS.reportPayment,
      strict: true,
    });
    if (ipRateLimit.unavailable || tokenRateLimit.unavailable) {
      throw new RateLimitError('Não foi possível validar esta solicitação agora. Tente novamente.');
    }
    if (!ipRateLimit.allowed || !tokenRateLimit.allowed) {
      throw new RateLimitError(
        'Muitas tentativas. Aguarde antes de informar o pagamento novamente.',
      );
    }

    const result = await reportCustomerPixPayment(parsed.data.reportToken);
    const dispatch = await dispatchCommittedOrderEvents({
      eventIds: result.outboxEventIds,
      publishDirect: async () => {
        await triggerPaymentUpdated(result.storeId, result.orderId, result.paymentStatus);
      },
    });
    return actionSuccess({
      paymentStatus: result.paymentStatus as ReportPixPaymentData['paymentStatus'],
      version: result.version,
      notificationPending: dispatch.notificationPending,
    });
  } catch (error) {
    return actionError(error);
  }
}

/**
 * Cria o pedido somente depois de uma nova cotação autoritativa dentro da
 * mesma transação serializável. Nenhum preço, zona ou cupom do navegador é
 * aceito como fonte de verdade.
 */
function deviceSessionIdFrom(rawPaymentContext: unknown) {
  return rawPaymentContext && typeof rawPaymentContext === 'object'
    ? parseMercadoPagoDeviceSessionId(
        (rawPaymentContext as { deviceSessionId?: unknown }).deviceSessionId,
      )
    : undefined;
}

/** O primeiro pedido de um servidor recém-iniciado paga a partida dele. */
let firstOrderInInstance = true;

export async function createOrderAction(
  storeSlug: string,
  rawInput: unknown,
  rawPaymentContext?: unknown,
): Promise<ActionResult<CreateOrderData>> {
  const startedAt = performance.now();
  const correlationId = crypto.randomUUID();
  const timer = createStepTimer();
  const firstInInstance = firstOrderInInstance;
  firstOrderInInstance = false;

  try {
    const parsed = checkoutSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new CheckoutError(
        'CART_INVALID',
        'Dados do checkout inválidos',
        400,
        parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      );
    }

    const input = parsed.data;
    const requestHeaders = await headers();
    const cookieStore = await cookies();
    const clientAddress = getClientAddress(requestHeaders);
    const strict = isDeployedRuntime();
    const limiter = getRateLimiter();
    const recognitionBrowserToken = cookieStore.get(getRecognitionCookieName())?.value ?? null;
    const consumerSessionToken = cookieStore.get(CONSUMER_SESSION_COOKIE)?.value ?? null;
    const identityRateKey =
      input.identityMode === 'VISITOR'
        ? normalizePhone(input.customerPhone)
        : input.identityMode === 'AUTHENTICATED'
          ? `authenticated:${consumerSessionToken ?? 'missing'}`
          : `recognized:${recognitionBrowserToken ?? 'missing'}`;
    const phoneHash = await sha256Hex(identityRateKey);
    const [ipRateLimit, phoneRateLimit] = await Promise.all([
      limiter.check({
        identifier: `order-ip:${storeSlug}:${clientAddress}`,
        ...RATE_LIMITS.createOrderByIp,
        strict,
      }),
      limiter.check({
        identifier: `order:${storeSlug}:${phoneHash}`,
        ...RATE_LIMITS.createOrder,
        strict,
      }),
    ]);

    if (ipRateLimit.unavailable || phoneRateLimit.unavailable) {
      throw new RateLimitError(
        'Não foi possível validar esta solicitação agora. Tente novamente em instantes.',
      );
    }
    if (!ipRateLimit.allowed || !phoneRateLimit.allowed) {
      throw new RateLimitError('Muitos pedidos em sequência. Aguarde um minuto.');
    }
    timer.mark('rateLimit');

    const currentDeviceToken = cookieStore.get(getStorefrontDeviceCookieName())?.value;
    const deviceToken = isStorefrontDeviceToken(currentDeviceToken)
      ? currentDeviceToken
      : createStorefrontDeviceToken();
    const order = await createOrder({
      input,
      storeSlug,
      recognitionBrowserToken,
      consumerSessionTokenHash: isConsumerSecret(consumerSessionToken)
        ? await hashConsumerSecret(consumerSessionToken)
        : null,
      deviceTokenHash: await hashStorefrontDeviceToken(deviceToken),
      timer,
    });

    if (order.rememberDeviceExpiresAt) {
      cookieStore.set(
        getStorefrontDeviceCookieName(),
        deviceToken,
        storefrontDeviceCookieOptions(order.rememberDeviceExpiresAt),
      );
    }

    let onlinePaymentState: CreateOrderData['onlinePaymentState'] = null;
    if (order.onlinePayment && order.mercadoPagoPaymentId) {
      const sync = await ensureMercadoPagoPixCreated(order.mercadoPagoPaymentId, {
        deviceSessionId: deviceSessionIdFrom(rawPaymentContext),
      });
      if (sync?.eventIds.length) {
        await dispatchCommittedOrderEvents({
          eventIds: sync.eventIds,
          publishDirect: async () => {
            await triggerPaymentUpdated(sync.storeId, sync.orderId, sync.paymentStatus);
            if (sync.becameActionable) {
              await triggerNewOrder(sync.storeId, sync.orderId, sync.orderNumber);
            }
          },
        });
      }
      const presentation = await getMercadoPagoPaymentPresentation(order.id);
      if (
        sync?.paymentStatus === 'FAILED' ||
        sync?.paymentStatus === 'CANCELLED' ||
        presentation?.creationStatus === 'FAILED'
      ) {
        const sandboxEmailRejected = sync?.failureCode === 'invalid_email_for_sandbox';
        throw new CheckoutError(
          'PAYMENT_CREATION_FAILED',
          sandboxEmailRejected
            ? MERCADO_PAGO_SANDBOX_PIX_EMAIL_MESSAGE
            : 'Não foi possível gerar o Pix. Revise os dados ou escolha dinheiro ou cartão no recebimento.',
          422,
          sandboxEmailRejected
            ? [{ path: 'payerEmail', code: 'invalid_email_for_sandbox' }]
            : [{ code: sync?.failureCode ?? 'PROVIDER_CREATE_FAILED' }],
        );
      }
      onlinePaymentState = presentation?.qrCode ? 'READY' : 'PENDING';
    } else if (order.created) {
      await dispatchCommittedOrderEvents({
        eventIds: order.outboxEventIds,
        publishDirect: async () => {
          await triggerNewOrder(order.storeId, order.id, order.orderNumber);
        },
      });
    }

    timer.mark(order.onlinePayment ? 'onlinePix' : 'notify');

    console.info('[CHECKOUT_ORDER_CREATED]', {
      correlationId,
      storeId: order.storeId,
      orderNumber: order.orderNumber,
      created: order.created,
      customerNameConflict: Boolean(order.customerNameConflict),
      durationMs: Math.round(performance.now() - startedAt),
      firstInInstance,
      steps: timer.steps,
    });

    return actionSuccess({
      publicToken: order.publicToken,
      orderNumber: order.orderNumber,
      paymentReportToken:
        !order.onlinePayment && input.paymentMethod === 'PIX' ? order.paymentReportToken : null,
      onlinePayment: order.onlinePayment,
      onlinePaymentState,
      diningSessionPublicToken: order.diningSessionPublicToken,
    });
  } catch (error) {
    timer.mark('failed');
    console.warn('[CHECKOUT_ORDER_REJECTED]', {
      correlationId,
      code: error instanceof DomainError ? error.code : 'INTERNAL_ERROR',
      durationMs: Math.round(performance.now() - startedAt),
      firstInInstance,
      steps: timer.steps,
    });
    return actionError(error);
  }
}

export async function createDineInOrderAction(
  tableToken: string,
  rawInput: unknown,
  rawPaymentContext?: unknown,
  /** Atendimento que o aparelho já tinha: detecta quem mudou de mesa. */
  visitSessionToken?: unknown,
): Promise<ActionResult<CreateOrderData>> {
  const startedAt = performance.now();
  const correlationId = crypto.randomUUID();

  try {
    const parsed = dineInCheckoutSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new CheckoutError(
        'CART_INVALID',
        'Dados do checkout inválidos',
        400,
        parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      );
    }

    const table = await resolveDiningTableContext(tableToken);
    if (!table) {
      throw new CheckoutError(
        'STORE_UNAVAILABLE',
        'Este QR Code não está disponível. Peça ajuda à equipe.',
        409,
      );
    }
    const requestHeaders = await headers();
    const clientAddress = getClientAddress(requestHeaders);
    const strict = isDeployedRuntime();
    const tokenKey = diningTableTokenFingerprint(tableToken);
    const [ipRateLimit, tableRateLimit] = await Promise.all([
      getRateLimiter().check({
        identifier: `dine-in-order-ip:${table.storeId}:${clientAddress}`,
        ...RATE_LIMITS.createOrderByIp,
        strict,
      }),
      getRateLimiter().check({
        identifier: `dine-in-order:${table.storeId}:${tokenKey}`,
        ...RATE_LIMITS.createOrder,
        strict,
      }),
    ]);
    if (ipRateLimit.unavailable || tableRateLimit.unavailable) {
      throw new RateLimitError(
        'Não foi possível validar esta solicitação agora. Tente novamente em instantes.',
      );
    }
    if (!ipRateLimit.allowed || !tableRateLimit.allowed) {
      throw new RateLimitError('Muitos pedidos em sequência. Aguarde um minuto.');
    }

    if (visitSessionToken !== undefined) {
      const visit = await getDiningVisit(visitSessionToken);
      if (visit.state === 'OPEN' && visit.tableToken !== tableToken) {
        throw new CheckoutError(
          'DINING_TABLE_CHANGED',
          `Seu atendimento foi para a ${visit.tableLabel}. Continue por lá para o pedido chegar no lugar certo.`,
          409,
        );
      }
    }

    const consumerSessionToken = (await cookies()).get(CONSUMER_SESSION_COOKIE)?.value;
    const order = await createOrder({
      input: parsed.data,
      tableToken,
      consumerSessionTokenHash: isConsumerSecret(consumerSessionToken)
        ? await hashConsumerSecret(consumerSessionToken)
        : null,
    });
    let onlinePaymentState: CreateOrderData['onlinePaymentState'] = null;
    if (order.onlinePayment && order.mercadoPagoPaymentId) {
      const sync = await ensureMercadoPagoPixCreated(order.mercadoPagoPaymentId, {
        deviceSessionId: deviceSessionIdFrom(rawPaymentContext),
      });
      if (sync?.eventIds.length) {
        await dispatchCommittedOrderEvents({
          eventIds: sync.eventIds,
          publishDirect: async () => {
            await triggerPaymentUpdated(sync.storeId, sync.orderId, sync.paymentStatus);
            if (sync.becameActionable) {
              await triggerNewOrder(sync.storeId, sync.orderId, sync.orderNumber);
            }
          },
        });
      }
      const presentation = await getMercadoPagoPaymentPresentation(order.id);
      if (
        sync?.paymentStatus === 'FAILED' ||
        sync?.paymentStatus === 'CANCELLED' ||
        presentation?.creationStatus === 'FAILED'
      ) {
        throw new CheckoutError(
          'PAYMENT_CREATION_FAILED',
          'Não foi possível gerar o Pix. Escolha dinheiro ou cartão na mesa.',
          422,
          [{ code: sync?.failureCode ?? 'PROVIDER_CREATE_FAILED' }],
        );
      }
      onlinePaymentState = presentation?.qrCode ? 'READY' : 'PENDING';
    } else if (order.created) {
      await dispatchCommittedOrderEvents({
        eventIds: order.outboxEventIds,
        publishDirect: async () => {
          await triggerNewOrder(order.storeId, order.id, order.orderNumber);
        },
      });
    }

    console.info('[DINE_IN_ORDER_CREATED]', {
      correlationId,
      storeId: order.storeId,
      orderNumber: order.orderNumber,
      created: order.created,
      durationMs: Math.round(performance.now() - startedAt),
    });

    return actionSuccess({
      publicToken: order.publicToken,
      orderNumber: order.orderNumber,
      paymentReportToken: null,
      onlinePayment: order.onlinePayment,
      onlinePaymentState,
      diningSessionPublicToken: order.diningSessionPublicToken,
    });
  } catch (error) {
    console.warn('[DINE_IN_ORDER_REJECTED]', {
      correlationId,
      code: error instanceof DomainError ? error.code : 'INTERNAL_ERROR',
      durationMs: Math.round(performance.now() - startedAt),
    });
    return actionError(error);
  }
}
