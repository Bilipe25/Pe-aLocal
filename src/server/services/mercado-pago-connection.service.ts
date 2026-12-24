import 'server-only';

import type { PaymentProviderConnectionStatus } from '@prisma/client';

import { requireAuthenticatedUser, requireTenantStoreAccess } from '@/server/auth';
import { getDb } from '@/server/database/client';
import { BusinessRuleError, ConflictError, NotFoundError } from '@/server/errors';
import { Permission } from '@/server/permissions';
import {
  exchangeMercadoPagoAuthorizationCode,
  getMercadoPagoSellerProfile,
  MercadoPagoApiError,
  refreshMercadoPagoToken,
} from '@/lib/mercado-pago/client';
import {
  assertMercadoPagoOrdersCompatibleAccessToken,
  assertMercadoPagoSellerEnvironment,
  getMercadoPagoConfig,
  getMercadoPagoOAuthEnvironment,
  isMercadoPagoEnabled,
  MERCADO_PAGO_AUTH_ORIGIN,
  MercadoPagoOrdersCredentialError,
  MercadoPagoOAuthEnvironmentMismatchError,
} from '@/lib/mercado-pago/config';
import {
  createPkceChallenge,
  credentialAad,
  decryptCredential,
  encryptCredential,
  randomBase64Url,
  sha256Hex,
} from '@/lib/mercado-pago/crypto';
import type { MercadoPagoOAuthFailureReason } from '@/lib/mercado-pago/oauth-feedback';
import { recordPaymentProviderAlert } from '@/server/services/payment-provider-alert.service';

/** Alertas que somem sozinhos quando a conexão volta a funcionar. */
const CONNECTION_ALERT_CODES = ['CONNECTION_REAUTH_REQUIRED', 'CONNECTION_REFRESH_FAILING'];

const OAUTH_TTL_MS = 10 * 60 * 1000;
const REFRESH_MARGIN_MS = 5 * 60 * 1000;
const REFRESH_LEASE_MS = 30 * 1000;

function logEnvironmentMismatch(input: {
  expectedEnvironment: 'sandbox' | 'production';
  receivedTestUser: boolean;
  storeId: string;
  tenantId: string;
}) {
  console.error('[MERCADO_PAGO_OAUTH_ENVIRONMENT_MISMATCH]', input);
}

function assertSellerMatchesToken(sellerId: string, tokenUserId: string) {
  if (sellerId !== tokenUserId) {
    throw new MercadoPagoApiError(
      'Resposta inválida do Mercado Pago.',
      502,
      'INVALID_RESPONSE',
      null,
      [{ path: 'seller.id', code: 'custom' }],
    );
  }
}

export class MercadoPagoOAuthCompletionError extends Error {
  constructor(
    readonly reason: MercadoPagoOAuthFailureReason,
    readonly returnPath: string,
  ) {
    super('Não foi possível concluir a conexão com o Mercado Pago.');
    this.name = 'MercadoPagoOAuthCompletionError';
  }
}

function classifyOAuthCompletionError(error: unknown): MercadoPagoOAuthFailureReason {
  if (!(error instanceof MercadoPagoApiError)) return 'internal_error';

  if (error.validationIssues.some((issue) => issue.path === 'access_token')) {
    return 'unsupported_credential';
  }

  switch (error.code.toLowerCase()) {
    case 'invalid_grant':
      return 'invalid_grant';
    case 'invalid_client':
      return 'invalid_client';
    case 'invalid_scope':
      return 'invalid_scope';
    case 'invalid_response':
      return 'invalid_response';
    case 'local_rate_limited':
      return 'rate_limited';
    default:
      return error.status === 429 ? 'rate_limited' : 'provider_error';
  }
}

function isUnsupportedCredentialResponse(error: unknown): boolean {
  return (
    error instanceof MercadoPagoApiError &&
    error.validationIssues.some((issue) => issue.path === 'access_token')
  );
}

function logOAuthCompletionFailure(input: {
  error: unknown;
  reason: MercadoPagoOAuthFailureReason;
  storeId: string;
  tenantId: string;
}) {
  console.error('[MP_OAUTH_CALLBACK_FAILED]', {
    reason: input.reason,
    providerCode: input.error instanceof MercadoPagoApiError ? input.error.code : null,
    providerStatus: input.error instanceof MercadoPagoApiError ? input.error.status : null,
    validationIssues:
      input.error instanceof MercadoPagoApiError ? input.error.validationIssues : [],
    storeId: input.storeId,
    tenantId: input.tenantId,
  });
}

function assertOnlinePaymentsEnabled(entitlement: { onlinePaymentsEnabled: boolean } | null) {
  if (!isMercadoPagoEnabled() || !entitlement?.onlinePaymentsEnabled) {
    throw new BusinessRuleError('O pagamento online não está disponível para esta loja.');
  }
}

interface MercadoPagoCapabilitySource {
  entitlement: { onlinePaymentsEnabled: boolean } | null;
  settings: { paymentMode: 'MANUAL' | 'ONLINE' } | null;
  paymentProviderConnections: Array<{
    status: PaymentProviderConnectionStatus;
    liveMode: boolean;
    connectedAt: Date | null;
    refreshedAt: Date | null;
    reauthRequiredAt: Date | null;
    providerUserId?: string | null;
    providerNickname?: string | null;
    tokenExpiresAt?: Date | null;
  }>;
}

export function resolveMercadoPagoCapability(
  store: MercadoPagoCapabilitySource,
  rolloutEnabled: boolean,
  environment: 'sandbox' | 'production',
) {
  if (!rolloutEnabled || !store.entitlement?.onlinePaymentsEnabled) return null;

  const connection = store.paymentProviderConnections[0] ?? null;
  const mode = store.settings?.paymentMode ?? 'MANUAL';
  const canSelectOnline = connection?.status === 'ACTIVE';

  return {
    mode,
    effectiveMode: mode === 'ONLINE' && canSelectOnline ? ('ONLINE' as const) : ('MANUAL' as const),
    connection,
    canSelectOnline,
    environment,
  } as const;
}

async function getMercadoPagoPaymentHealth(tenantId: string, storeId: string) {
  const db = getDb();
  const latestSuccessfulPayment = await db.mercadoPagoPayment.findFirst({
    where: {
      tenantId,
      storeId,
      creationStatus: 'CREATED',
      providerOrderId: { not: null },
    },
    orderBy: [{ lastSyncedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
    select: { lastSyncedAt: true, createdAt: true },
  });
  const recoveredAt =
    latestSuccessfulPayment?.lastSyncedAt ?? latestSuccessfulPayment?.createdAt ?? null;
  const failureWhere = {
    provider: 'MERCADO_PAGO' as const,
    tenantId,
    storeId,
    status: 'OPEN' as const,
    code: { startsWith: 'ORDER_CREATE_' },
    ...(recoveredAt ? { lastOccurredAt: { gt: recoveredAt } } : {}),
  };
  const [failedCharges, latestFailure] = await Promise.all([
    db.paymentProviderAlert.count({ where: failureWhere }),
    db.paymentProviderAlert.findFirst({
      where: failureWhere,
      orderBy: { lastOccurredAt: 'desc' },
      select: { lastOccurredAt: true },
    }),
  ]);

  return failedCharges > 0 && latestFailure
    ? {
        status: 'DEGRADED' as const,
        failedCharges,
        lastFailureAt: latestFailure.lastOccurredAt,
      }
    : null;
}

export async function getMercadoPagoCapability(storeId: string) {
  const { session } = await requireTenantStoreAccess(storeId, Permission.VIEW_PAYMENT_SETTINGS);
  const store = await getDb().store.findFirst({
    where: { id: storeId, tenantId: session.tenantId },
    select: {
      entitlement: { select: { onlinePaymentsEnabled: true } },
      settings: { select: { paymentMode: true } },
      paymentProviderConnections: {
        where: { provider: 'MERCADO_PAGO' },
        take: 1,
        select: {
          status: true,
          liveMode: true,
          connectedAt: true,
          refreshedAt: true,
          reauthRequiredAt: true,
          providerUserId: true,
          providerNickname: true,
          tokenExpiresAt: true,
        },
      },
    },
  });
  if (!store) throw new NotFoundError('Loja');
  const capability = resolveMercadoPagoCapability(
    store,
    isMercadoPagoEnabled(),
    getMercadoPagoOAuthEnvironment(),
  );
  if (!capability) return null;
  const paymentHealth = await getMercadoPagoPaymentHealth(session.tenantId, storeId);
  return { ...capability, paymentHealth };
}

/**
 * Por que o Pix automático não aparece para a loja: fora do plano ou ainda
 * não ligado na plataforma. `null` quando está disponível.
 */
export async function getOnlinePaymentUnavailableReason(storeId: string) {
  const { session } = await requireTenantStoreAccess(storeId, Permission.VIEW_PAYMENT_SETTINGS);
  const entitlement = await getDb().storeEntitlement.findFirst({
    where: { storeId, tenantId: session.tenantId },
    select: { onlinePaymentsEnabled: true },
  });
  if (!entitlement?.onlinePaymentsEnabled) return 'not_in_plan' as const;
  if (!isMercadoPagoEnabled()) return 'platform_off' as const;
  return null;
}

export async function startMercadoPagoOAuth(storeId: string) {
  const { session } = await requireTenantStoreAccess(storeId, Permission.EDIT_PAYMENT_SETTINGS);
  const store = await getDb().store.findFirst({
    where: { id: storeId, tenantId: session.tenantId },
    select: { entitlement: { select: { onlinePaymentsEnabled: true } } },
  });
  if (!store) throw new NotFoundError('Loja');
  assertOnlinePaymentsEnabled(store.entitlement);

  const config = getMercadoPagoConfig();
  const state = randomBase64Url(32);
  const verifier = randomBase64Url(64);
  const [stateHash, challenge, encryptedVerifier] = await Promise.all([
    sha256Hex(state),
    createPkceChallenge(verifier),
    encryptCredential(
      verifier,
      config.encryptionKey,
      credentialAad({
        tenantId: session.tenantId,
        storeId,
        provider: 'MERCADO_PAGO',
        kind: 'pkce_verifier',
      }),
    ),
  ]);
  const returnPath = `/dashboard/stores/${encodeURIComponent(storeId)}/payments`;
  await getDb().paymentProviderOAuthAttempt.create({
    data: {
      tenantId: session.tenantId,
      storeId,
      provider: 'MERCADO_PAGO',
      initiatedById: session.userId,
      stateHash,
      codeVerifierCiphertext: encryptedVerifier.ciphertext,
      codeVerifierIv: encryptedVerifier.iv,
      returnPath,
      expiresAt: new Date(Date.now() + OAUTH_TTL_MS),
    },
  });
  console.info('[MP_OAUTH_STARTED]', { storeId });

  const authorizationUrl = new URL('/authorization', MERCADO_PAGO_AUTH_ORIGIN);
  authorizationUrl.searchParams.set('client_id', config.clientId);
  authorizationUrl.searchParams.set('response_type', 'code');
  authorizationUrl.searchParams.set('platform_id', 'mp');
  authorizationUrl.searchParams.set('redirect_uri', config.redirectUri);
  authorizationUrl.searchParams.set('state', state);
  authorizationUrl.searchParams.set('scope', 'offline_access read write');
  authorizationUrl.searchParams.set('code_challenge', challenge);
  authorizationUrl.searchParams.set('code_challenge_method', 'S256');
  return authorizationUrl.toString();
}

export async function completeMercadoPagoOAuth(state: string, code: string) {
  const session = await requireAuthenticatedUser();
  if (!session.tenantId || !state || !code) {
    throw new BusinessRuleError('Não foi possível concluir a conexão com o Mercado Pago.');
  }
  const config = getMercadoPagoConfig();
  const stateHash = await sha256Hex(state);
  const attempt = await getDb().paymentProviderOAuthAttempt.findUnique({
    where: { stateHash },
    include: { store: { select: { entitlement: { select: { onlinePaymentsEnabled: true } } } } },
  });
  if (
    !attempt ||
    attempt.consumedAt ||
    attempt.expiresAt <= new Date() ||
    attempt.initiatedById !== session.userId ||
    attempt.tenantId !== session.tenantId ||
    !attempt.codeVerifierCiphertext ||
    !attempt.codeVerifierIv
  ) {
    throw new BusinessRuleError('Esta tentativa de conexão expirou ou já foi utilizada.');
  }
  // O papel pode ter mudado entre iniciar a conexão e voltar do Mercado Pago.
  await requireTenantStoreAccess(attempt.storeId, Permission.EDIT_PAYMENT_SETTINGS);
  assertOnlinePaymentsEnabled(attempt.store.entitlement);

  const verifier = await decryptCredential(
    { ciphertext: attempt.codeVerifierCiphertext, iv: attempt.codeVerifierIv },
    config.encryptionKey,
    credentialAad({
      tenantId: attempt.tenantId,
      storeId: attempt.storeId,
      provider: 'MERCADO_PAGO',
      kind: 'pkce_verifier',
      version: attempt.credentialVersion,
    }),
  );
  const claimed = await getDb().paymentProviderOAuthAttempt.updateMany({
    where: { id: attempt.id, consumedAt: null, expiresAt: { gt: new Date() } },
    data: { consumedAt: new Date(), codeVerifierCiphertext: null, codeVerifierIv: null },
  });
  if (claimed.count !== 1) throw new ConflictError('A conexão já está sendo concluída.');

  try {
    const token = await exchangeMercadoPagoAuthorizationCode({
      environment: config.oauthEnvironment,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      redirectUri: config.redirectUri,
      code,
      codeVerifier: verifier,
    });
    const seller = await getMercadoPagoSellerProfile({
      accessToken: token.access_token,
    });
    assertSellerMatchesToken(seller.id, token.user_id);
    try {
      assertMercadoPagoSellerEnvironment(
        seller.tags.includes('test_user'),
        config.oauthEnvironment,
      );
    } catch (error) {
      if (error instanceof MercadoPagoOAuthEnvironmentMismatchError) {
        logEnvironmentMismatch({
          expectedEnvironment: error.expectedEnvironment,
          receivedTestUser: error.receivedTestUser,
          storeId: attempt.storeId,
          tenantId: attempt.tenantId,
        });
        throw new MercadoPagoOAuthCompletionError('environment_mismatch', attempt.returnPath);
      }
      throw error;
    }
    const [access, refresh] = await Promise.all([
      encryptCredential(
        token.access_token,
        config.encryptionKey,
        credentialAad({
          tenantId: attempt.tenantId,
          storeId: attempt.storeId,
          provider: 'MERCADO_PAGO',
          kind: 'access_token',
        }),
      ),
      encryptCredential(
        token.refresh_token,
        config.encryptionKey,
        credentialAad({
          tenantId: attempt.tenantId,
          storeId: attempt.storeId,
          provider: 'MERCADO_PAGO',
          kind: 'refresh_token',
        }),
      ),
    ]);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + token.expires_in * 1000);
    const scopes = token.scope.split(/\s+/u).filter(Boolean);
    if (!scopes.includes('read') || !scopes.includes('write')) {
      throw new MercadoPagoOAuthCompletionError('missing_scope', attempt.returnPath);
    }
    return await getDb().$transaction(async (tx) => {
      const connection = await tx.storePaymentProviderConnection.upsert({
        where: { storeId_provider: { storeId: attempt.storeId, provider: 'MERCADO_PAGO' } },
        update: {
          status: 'ACTIVE',
          providerUserId: token.user_id,
          providerNickname: seller.nickname ?? null,
          liveMode: token.live_mode,
          scopes,
          accessTokenCiphertext: access.ciphertext,
          accessTokenIv: access.iv,
          refreshTokenCiphertext: refresh.ciphertext,
          refreshTokenIv: refresh.iv,
          tokenExpiresAt: expiresAt,
          connectedAt: now,
          refreshedAt: now,
          disconnectedAt: null,
          reauthRequiredAt: null,
          lastErrorCode: null,
        },
        create: {
          tenantId: attempt.tenantId,
          storeId: attempt.storeId,
          provider: 'MERCADO_PAGO',
          status: 'ACTIVE',
          providerUserId: token.user_id,
          providerNickname: seller.nickname ?? null,
          liveMode: token.live_mode,
          scopes,
          accessTokenCiphertext: access.ciphertext,
          accessTokenIv: access.iv,
          refreshTokenCiphertext: refresh.ciphertext,
          refreshTokenIv: refresh.iv,
          tokenExpiresAt: expiresAt,
          connectedAt: now,
          refreshedAt: now,
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId: attempt.tenantId,
          storeId: attempt.storeId,
          userId: session.userId,
          action: 'PAYMENT_PROVIDER_CONNECTED',
          entity: 'StorePaymentProviderConnection',
          entityId: connection.id,
          metadata: { provider: 'MERCADO_PAGO', liveMode: token.live_mode, scopes },
        },
      });
      await tx.paymentProviderAlert.updateMany({
        where: {
          provider: 'MERCADO_PAGO',
          tenantId: attempt.tenantId,
          storeId: attempt.storeId,
          status: 'OPEN',
          code: { in: CONNECTION_ALERT_CODES },
        },
        data: { status: 'RESOLVED', resolvedAt: now },
      });
      console.info('[MP_OAUTH_CONNECTED]', { storeId: attempt.storeId, liveMode: token.live_mode });
      return { returnPath: attempt.returnPath };
    });
  } catch (error) {
    const reason =
      error instanceof MercadoPagoOAuthCompletionError
        ? error.reason
        : classifyOAuthCompletionError(error);
    logOAuthCompletionFailure({
      error,
      reason,
      storeId: attempt.storeId,
      tenantId: attempt.tenantId,
    });
    if (error instanceof MercadoPagoOAuthCompletionError) throw error;
    throw new MercadoPagoOAuthCompletionError(reason, attempt.returnPath);
  }
}

export async function disconnectMercadoPago(storeId: string, expectedConfigurationVersion: number) {
  const { session } = await requireTenantStoreAccess(storeId, Permission.EDIT_PAYMENT_SETTINGS);
  return getDb().$transaction(async (tx) => {
    const store = await tx.store.findFirst({
      where: {
        id: storeId,
        tenantId: session.tenantId,
        configurationVersion: expectedConfigurationVersion,
      },
      select: { slug: true },
    });
    if (!store) {
      throw new ConflictError('As configurações foram alteradas. Recarregue a página.');
    }
    const connection = await tx.storePaymentProviderConnection.findFirst({
      where: { tenantId: session.tenantId, storeId, provider: 'MERCADO_PAGO' },
    });
    if (!connection) throw new NotFoundError('Conexão Mercado Pago');
    const advanced = await tx.store.updateMany({
      where: {
        id: storeId,
        tenantId: session.tenantId,
        configurationVersion: expectedConfigurationVersion,
      },
      data: { configurationVersion: { increment: 1 } },
    });
    if (advanced.count !== 1) {
      throw new ConflictError('As configurações foram alteradas. Recarregue a página.');
    }
    const pendingPayments = await tx.mercadoPagoPayment.count({
      where: { connectionId: connection.id, payment: { status: 'PENDING' } },
    });
    const updated = await tx.storePaymentProviderConnection.update({
      where: { id: connection.id },
      data: {
        status: 'DISCONNECTED',
        disconnectedAt: new Date(),
        lastErrorCode: null,
        ...(pendingPayments > 0
          ? {}
          : {
              accessTokenCiphertext: null,
              accessTokenIv: null,
              refreshTokenCiphertext: null,
              refreshTokenIv: null,
              tokenExpiresAt: null,
            }),
      },
    });
    await tx.storeSettings.updateMany({ where: { storeId }, data: { paymentMode: 'MANUAL' } });
    await tx.auditLog.create({
      data: {
        tenantId: session.tenantId,
        storeId,
        userId: session.userId,
        action: 'PAYMENT_PROVIDER_DISCONNECTED',
        entity: 'StorePaymentProviderConnection',
        entityId: updated.id,
        metadata: {
          provider: 'MERCADO_PAGO',
          credentialsRetainedForPendingPayments: pendingPayments > 0,
        },
      },
    });
    return {
      connection: updated,
      storeId,
      storeSlug: store.slug,
      configurationVersion: expectedConfigurationVersion + 1,
    };
  });
}

export async function updateStorePaymentMode(
  storeId: string,
  expectedConfigurationVersion: number,
  mode: 'MANUAL' | 'ONLINE',
) {
  const { session, store } = await requireTenantStoreAccess(
    storeId,
    Permission.EDIT_PAYMENT_SETTINGS,
  );
  return getDb().$transaction(async (tx) => {
    const current = await tx.store.findFirst({
      where: {
        id: storeId,
        tenantId: session.tenantId,
        configurationVersion: expectedConfigurationVersion,
      },
      select: {
        slug: true,
        entitlement: { select: { onlinePaymentsEnabled: true } },
        settings: { select: { paymentMode: true } },
        paymentProviderConnections: {
          where: { provider: 'MERCADO_PAGO' },
          take: 1,
          select: { status: true },
        },
      },
    });
    if (!current) throw new ConflictError('As configurações foram alteradas. Recarregue a página.');
    if (mode === 'ONLINE') {
      assertOnlinePaymentsEnabled(current.entitlement);
      if (current.paymentProviderConnections[0]?.status !== 'ACTIVE') {
        throw new BusinessRuleError('Conecte sua conta Mercado Pago antes de ativar o online.');
      }
    }
    const advanced = await tx.store.updateMany({
      where: {
        id: storeId,
        tenantId: session.tenantId,
        configurationVersion: expectedConfigurationVersion,
      },
      data: { configurationVersion: { increment: 1 } },
    });
    if (advanced.count !== 1)
      throw new ConflictError('As configurações foram alteradas. Recarregue a página.');
    await tx.storeSettings.upsert({
      where: { storeId },
      update: { paymentMode: mode },
      create: { storeId, paymentMode: mode },
    });
    await tx.auditLog.create({
      data: {
        tenantId: session.tenantId,
        storeId,
        userId: session.userId,
        action: 'UPDATE',
        entity: 'StoreSettings',
        entityId: storeId,
        metadata: {
          section: 'payment-mode',
          previousMode: current.settings?.paymentMode ?? 'MANUAL',
          nextMode: mode,
          expectedConfigurationVersion,
        },
      },
    });
    return {
      storeId: store.id,
      storeSlug: current.slug,
      configurationVersion: expectedConfigurationVersion + 1,
    };
  });
}

export async function markMercadoPagoReauthRequired(connectionId: string, code: string) {
  const connection = await getDb().storePaymentProviderConnection.findUnique({
    where: { id: connectionId },
    select: { tenantId: true, storeId: true, status: true },
  });
  // O lojista precisa saber que o Pix automático caiu, sem depender de abrir
  // a tela de Pagamentos por acaso.
  if (connection && connection.status !== 'DISCONNECTED' && connection.status !== 'REVOKED') {
    await recordPaymentProviderAlert({
      code: 'CONNECTION_REAUTH_REQUIRED',
      priority: 'CRITICAL',
      tenantId: connection.tenantId,
      storeId: connection.storeId,
    });
  }
  await getDb().storePaymentProviderConnection.updateMany({
    where: { id: connectionId },
    data: {
      status: 'REAUTH_REQUIRED',
      reauthRequiredAt: new Date(),
      lastErrorCode: code.slice(0, 64),
      refreshLeaseId: null,
      refreshLeaseExpiresAt: null,
    },
  });
}

async function requireOrdersCompatibleStoredToken(connectionId: string, accessToken: string) {
  try {
    assertMercadoPagoOrdersCompatibleAccessToken(accessToken);
    return accessToken;
  } catch (error) {
    if (!(error instanceof MercadoPagoOrdersCredentialError)) throw error;
    await markMercadoPagoReauthRequired(connectionId, error.code);
    console.warn('[MP_REAUTH_REQUIRED]', { connectionId, code: error.code });
    throw new BusinessRuleError(
      'Reconecte a conta Mercado Pago para usar uma credencial compatível com pagamentos Pix.',
    );
  }
}

export async function getMercadoPagoAccessToken(
  connectionId: string,
  options: { forceRefresh?: boolean; allowReconciliation?: boolean } = {},
): Promise<string> {
  const config = getMercadoPagoConfig();
  const connection = await getDb().storePaymentProviderConnection.findUnique({
    where: { id: connectionId },
  });
  if (!connection || !connection.accessTokenCiphertext || !connection.accessTokenIv) {
    throw new BusinessRuleError('A conexão Mercado Pago precisa ser refeita.');
  }
  const allowedStatuses: PaymentProviderConnectionStatus[] = options.allowReconciliation
    ? ['ACTIVE', 'DISCONNECTED', 'ERROR', 'REAUTH_REQUIRED']
    : ['ACTIVE'];
  if (!allowedStatuses.includes(connection.status)) {
    throw new BusinessRuleError('A conta Mercado Pago não está conectada.');
  }
  const needsRefresh =
    options.forceRefresh ||
    !connection.tokenExpiresAt ||
    connection.tokenExpiresAt.getTime() <= Date.now() + REFRESH_MARGIN_MS;
  if (!needsRefresh) {
    const accessToken = await decryptCredential(
      { ciphertext: connection.accessTokenCiphertext, iv: connection.accessTokenIv },
      config.encryptionKey,
      credentialAad({
        tenantId: connection.tenantId,
        storeId: connection.storeId,
        provider: 'MERCADO_PAGO',
        kind: 'access_token',
        version: connection.credentialVersion,
      }),
    );
    return requireOrdersCompatibleStoredToken(connection.id, accessToken);
  }
  if (!connection.refreshTokenCiphertext || !connection.refreshTokenIv) {
    await markMercadoPagoReauthRequired(connection.id, 'MISSING_REFRESH_TOKEN');
    throw new BusinessRuleError('Reconecte a conta Mercado Pago.');
  }

  const leaseId = crypto.randomUUID();
  const lease = await getDb().storePaymentProviderConnection.updateMany({
    where: {
      id: connection.id,
      OR: [{ refreshLeaseExpiresAt: null }, { refreshLeaseExpiresAt: { lt: new Date() } }],
    },
    data: {
      refreshLeaseId: leaseId,
      refreshLeaseExpiresAt: new Date(Date.now() + REFRESH_LEASE_MS),
    },
  });
  if (lease.count !== 1) {
    const current = await getDb().storePaymentProviderConnection.findUnique({
      where: { id: connection.id },
    });
    if (
      current?.accessTokenCiphertext &&
      current.accessTokenIv &&
      current.tokenExpiresAt &&
      current.tokenExpiresAt.getTime() > Date.now() + 30_000
    ) {
      const accessToken = await decryptCredential(
        { ciphertext: current.accessTokenCiphertext, iv: current.accessTokenIv },
        config.encryptionKey,
        credentialAad({
          tenantId: current.tenantId,
          storeId: current.storeId,
          provider: 'MERCADO_PAGO',
          kind: 'access_token',
          version: current.credentialVersion,
        }),
      );
      return requireOrdersCompatibleStoredToken(connection.id, accessToken);
    }
    throw new ConflictError('A credencial está sendo atualizada. Tente novamente.');
  }

  try {
    const refreshToken = await decryptCredential(
      { ciphertext: connection.refreshTokenCiphertext, iv: connection.refreshTokenIv },
      config.encryptionKey,
      credentialAad({
        tenantId: connection.tenantId,
        storeId: connection.storeId,
        provider: 'MERCADO_PAGO',
        kind: 'refresh_token',
        version: connection.credentialVersion,
      }),
    );
    const token = await refreshMercadoPagoToken({
      environment: config.oauthEnvironment,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      refreshToken,
    });
    assertMercadoPagoOrdersCompatibleAccessToken(token.access_token);
    if (config.oauthEnvironment === 'sandbox' && !connection.liveMode && token.live_mode) {
      throw new MercadoPagoOrdersCredentialError();
    }
    const seller = await getMercadoPagoSellerProfile({
      accessToken: token.access_token,
    });
    assertSellerMatchesToken(seller.id, token.user_id);
    if (token.user_id !== connection.providerUserId) {
      throw new MercadoPagoApiError(
        'Resposta inválida do Mercado Pago.',
        502,
        'INVALID_RESPONSE',
        null,
        [{ path: 'user_id', code: 'custom' }],
      );
    }
    assertMercadoPagoSellerEnvironment(seller.tags.includes('test_user'), config.oauthEnvironment);
    const [access, refresh] = await Promise.all([
      encryptCredential(
        token.access_token,
        config.encryptionKey,
        credentialAad({
          tenantId: connection.tenantId,
          storeId: connection.storeId,
          provider: 'MERCADO_PAGO',
          kind: 'access_token',
        }),
      ),
      encryptCredential(
        token.refresh_token,
        config.encryptionKey,
        credentialAad({
          tenantId: connection.tenantId,
          storeId: connection.storeId,
          provider: 'MERCADO_PAGO',
          kind: 'refresh_token',
        }),
      ),
    ]);
    const updated = await getDb().storePaymentProviderConnection.updateMany({
      where: { id: connection.id, refreshLeaseId: leaseId },
      data: {
        status: connection.status === 'DISCONNECTED' ? 'DISCONNECTED' : 'ACTIVE',
        providerUserId: token.user_id,
        ...(seller.nickname ? { providerNickname: seller.nickname } : {}),
        liveMode: token.live_mode,
        scopes: token.scope.split(/\s+/u).filter(Boolean),
        accessTokenCiphertext: access.ciphertext,
        accessTokenIv: access.iv,
        refreshTokenCiphertext: refresh.ciphertext,
        refreshTokenIv: refresh.iv,
        tokenExpiresAt: new Date(Date.now() + token.expires_in * 1000),
        refreshedAt: new Date(),
        reauthRequiredAt: null,
        lastErrorCode: null,
        refreshLeaseId: null,
        refreshLeaseExpiresAt: null,
      },
    });
    if (updated.count !== 1)
      throw new ConflictError('A credencial foi atualizada por outro processo.');
    return token.access_token;
  } catch (error) {
    const code = isUnsupportedCredentialResponse(error)
      ? 'ORDERS_UNSUPPORTED_CREDENTIAL'
      : error instanceof MercadoPagoApiError ||
          error instanceof MercadoPagoOAuthEnvironmentMismatchError ||
          error instanceof MercadoPagoOrdersCredentialError
        ? error.code
        : 'REFRESH_FAILED';
    if (error instanceof MercadoPagoOAuthEnvironmentMismatchError) {
      logEnvironmentMismatch({
        expectedEnvironment: error.expectedEnvironment,
        receivedTestUser: error.receivedTestUser,
        storeId: connection.storeId,
        tenantId: connection.tenantId,
      });
    }
    if (
      error instanceof MercadoPagoOrdersCredentialError ||
      error instanceof MercadoPagoOAuthEnvironmentMismatchError ||
      isUnsupportedCredentialResponse(error) ||
      (error instanceof MercadoPagoApiError &&
        (error.status === 401 || error.code.toLowerCase() === 'invalid_grant'))
    ) {
      await markMercadoPagoReauthRequired(connection.id, code);
      console.warn('[MP_REAUTH_REQUIRED]', { connectionId: connection.id, code });
    } else {
      await getDb().storePaymentProviderConnection.updateMany({
        where: { id: connection.id, refreshLeaseId: leaseId },
        data: {
          status: 'ERROR',
          lastErrorCode: code.slice(0, 64),
          refreshLeaseId: null,
          refreshLeaseExpiresAt: null,
        },
      });
    }
    throw error;
  }
}

/** Renova com folga: o token vale 180 dias e, vencido, exige nova autorização. */
const PROACTIVE_REFRESH_WINDOW_MS = 30 * 24 * 60 * 60_000;
/** Espera entre tentativas de tirar uma conexão do estado ERROR. */
const ERROR_RETRY_BACKOFF_MS = 10 * 60_000;

/**
 * Manutenção dos tokens, rodada pelo worker de eventos:
 * - renova antes de vencer os tokens com menos de 30 dias de validade, mesmo
 *   de lojas que ficaram um tempo sem vender com Pix;
 * - tenta de novo, com espera, as conexões que caíram em ERROR por falha
 *   passageira, para o Pix automático voltar sem o lojista reconectar;
 * - deixa um alerta visível para a loja quando é preciso reconectar ou quando
 *   a renovação continua falhando, e resolve o alerta quando volta.
 */
export async function maintainMercadoPagoConnections(options: { limit?: number; now?: Date } = {}) {
  const now = options.now ?? new Date();
  const db = getDb();
  const candidates = await db.storePaymentProviderConnection.findMany({
    where: {
      provider: 'MERCADO_PAGO',
      accessTokenCiphertext: { not: null },
      refreshTokenCiphertext: { not: null },
      OR: [
        {
          status: 'ACTIVE',
          tokenExpiresAt: { lte: new Date(now.getTime() + PROACTIVE_REFRESH_WINDOW_MS) },
        },
        { status: 'ERROR', updatedAt: { lte: new Date(now.getTime() - ERROR_RETRY_BACKOFF_MS) } },
      ],
    },
    orderBy: { tokenExpiresAt: 'asc' },
    take: options.limit ?? 10,
    select: { id: true, tenantId: true, storeId: true },
  });

  let refreshed = 0;
  let failed = 0;
  for (const connection of candidates) {
    try {
      await getMercadoPagoAccessToken(connection.id, {
        allowReconciliation: true,
        forceRefresh: true,
      });
      refreshed += 1;
      await db.paymentProviderAlert.updateMany({
        where: {
          provider: 'MERCADO_PAGO',
          tenantId: connection.tenantId,
          storeId: connection.storeId,
          status: 'OPEN',
          code: { in: CONNECTION_ALERT_CODES },
        },
        data: { status: 'RESOLVED', resolvedAt: new Date() },
      });
    } catch (error) {
      if (error instanceof ConflictError) continue; // outra renovação em andamento
      failed += 1;
      const current = await db.storePaymentProviderConnection.findUnique({
        where: { id: connection.id },
        select: { status: true },
      });
      const reauth = current?.status === 'REAUTH_REQUIRED';
      await recordPaymentProviderAlert({
        code: reauth ? 'CONNECTION_REAUTH_REQUIRED' : 'CONNECTION_REFRESH_FAILING',
        priority: reauth ? 'CRITICAL' : 'HIGH',
        tenantId: connection.tenantId,
        storeId: connection.storeId,
      });
      console.warn('[MP_CONNECTION_MAINTENANCE_FAILED]', {
        connectionId: connection.id,
        status: current?.status ?? 'UNKNOWN',
      });
    }
  }
  // Conexões feitas antes de o apelido ser guardado: busca uma vez, sem
  // renovar o token, para a tela de Pagamentos mostrar qual conta está ligada.
  const withoutNickname = await db.storePaymentProviderConnection.findMany({
    where: {
      provider: 'MERCADO_PAGO',
      status: 'ACTIVE',
      providerNickname: null,
      accessTokenCiphertext: { not: null },
    },
    take: 5,
    select: { id: true },
  });
  for (const connection of withoutNickname) {
    try {
      const accessToken = await getMercadoPagoAccessToken(connection.id);
      const profile = await getMercadoPagoSellerProfile({ accessToken });
      if (profile.nickname) {
        await db.storePaymentProviderConnection.updateMany({
          where: { id: connection.id, providerNickname: null },
          data: { providerNickname: profile.nickname },
        });
      }
    } catch {
      // Sem apelido a tela mostra o número da conta; tenta de novo depois.
    }
  }

  return { checked: candidates.length, refreshed, failed };
}

export async function revokeMercadoPagoConnections(providerUserId: string) {
  return getDb().storePaymentProviderConnection.updateMany({
    where: { provider: 'MERCADO_PAGO', providerUserId },
    data: {
      status: 'REVOKED',
      accessTokenCiphertext: null,
      accessTokenIv: null,
      refreshTokenCiphertext: null,
      refreshTokenIv: null,
      tokenExpiresAt: null,
      reauthRequiredAt: new Date(),
      lastErrorCode: 'APPLICATION_DEAUTHORIZED',
    },
  });
}
