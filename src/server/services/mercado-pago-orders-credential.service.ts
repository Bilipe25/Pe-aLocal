import 'server-only';

import { getMercadoPagoSellerProfile } from '@/lib/mercado-pago/client';
import {
  assertMercadoPagoSellerEnvironment,
  getMercadoPagoConfig,
  getMercadoPagoTestAccessToken,
  MercadoPagoOrdersCredentialError,
} from '@/lib/mercado-pago/config';
import { SANDBOX_OAUTH_REFERENCE_PREFIX } from '@/lib/mercado-pago/sandbox';
import { getDb } from '@/server/database/client';
import { NotFoundError } from '@/server/errors';
import { getMercadoPagoAccessToken } from './mercado-pago-connection.service';

export interface MercadoPagoOrdersCredential {
  accessToken: string;
  expectedProviderUserId: string;
  source: 'OAUTH' | 'APPLICATION_TEST';
}

let sandboxCredentialCache: {
  accessToken: string;
  promise: Promise<MercadoPagoOrdersCredential>;
} | null = null;

async function loadSandboxCredential(accessToken: string): Promise<MercadoPagoOrdersCredential> {
  const seller = await getMercadoPagoSellerProfile({ accessToken });
  assertMercadoPagoSellerEnvironment(seller.tags.includes('test_user'), 'sandbox');
  return {
    accessToken,
    expectedProviderUserId: seller.id,
    source: 'APPLICATION_TEST',
  };
}

export async function getMercadoPagoOrdersCredential(
  { connectionId, externalReference }: { connectionId: string; externalReference: string },
  options: { forceRefresh?: boolean; allowReconciliation?: boolean } = {},
): Promise<MercadoPagoOrdersCredential> {
  const config = getMercadoPagoConfig();
  const sandbox = config.oauthEnvironment === 'sandbox';
  if (sandbox && !externalReference.startsWith(SANDBOX_OAUTH_REFERENCE_PREFIX)) {
    const accessToken = getMercadoPagoTestAccessToken();
    if (sandboxCredentialCache?.accessToken !== accessToken) {
      const promise = loadSandboxCredential(accessToken).catch((error) => {
        if (sandboxCredentialCache?.promise === promise) sandboxCredentialCache = null;
        throw error;
      });
      sandboxCredentialCache = { accessToken, promise };
    }
    return sandboxCredentialCache.promise;
  }

  const connection = await getDb().storePaymentProviderConnection.findUnique({
    where: { id: connectionId },
    select: { providerUserId: true, liveMode: true },
  });
  if (!connection) throw new NotFoundError('Conexão Mercado Pago');
  if (sandbox && connection.liveMode !== false) throw new MercadoPagoOrdersCredentialError();
  const accessToken = await getMercadoPagoAccessToken(connectionId, options);
  if (sandbox) {
    const seller = await getMercadoPagoSellerProfile({ accessToken });
    assertMercadoPagoSellerEnvironment(seller.tags.includes('test_user'), 'sandbox');
    if (seller.id !== connection.providerUserId) throw new MercadoPagoOrdersCredentialError();
  }
  return {
    accessToken,
    expectedProviderUserId: connection.providerUserId,
    source: 'OAUTH',
  };
}
