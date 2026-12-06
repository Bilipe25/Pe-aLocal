import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assertOfferUsageAvailable,
  getOfferUsageEligibility,
} from '@/server/services/offer-usage.service';

const scope = { tenantId: 'tenant-a', storeId: 'store-a' };
const offer = { id: 'offer-a', name: 'Oferta', maxUsesPerCustomer: 1, maxTotalUses: 10 };
const tx = { storeOfferUsage: { groupBy: vi.fn() }, $queryRaw: vi.fn() };
let totals: { offerId: string; _count: { _all: number } }[];
let identities: { offerId: string; consumerIdentityId: string | null; _count: { _all: number } }[];
const eligibility = (id: string | null = null) =>
  getOfferUsageEligibility(tx as never, scope, [offer], id);

describe('cotas de ofertas por identidade verificada', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    totals = [];
    identities = [];
    tx.$queryRaw.mockResolvedValue([{ id: offer.id }]);
    tx.storeOfferUsage.groupBy.mockImplementation(({ by }) =>
      Promise.resolve(by.length === 1 ? totals : identities),
    );
  });
  it('não considera nome/telefone/customerId como identidade', async () => {
    expect((await eligibility()).get(offer.id)?.code).toBe('IDENTITY_REQUIRED');
    expect(tx.storeOfferUsage.groupBy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ ...scope, OR: [{ consumerIdentityId: null }] }),
      }),
    );
  });
  it('aceita sessão resolvida no servidor sem retornar identidade ou contagens ao público', async () => {
    expect((await eligibility('verified-a')).size).toBe(0);
    identities = [{ offerId: offer.id, consumerIdentityId: 'verified-a', _count: { _all: 1 } }];
    const denied = (await eligibility('verified-a')).get(offer.id);
    expect(denied?.code).toBe('LIMIT_REACHED');
    expect(JSON.stringify(denied)).not.toContain('verified-a');
    expect(denied).not.toHaveProperty('_count');
  });
  it('não consome o limite de outra identidade', async () => {
    identities = [{ offerId: offer.id, consumerIdentityId: 'other', _count: { _all: 9 } }];
    expect((await eligibility('verified-a')).size).toBe(0);
  });
  it('não reinicia silenciosamente uma cota com histórico sem prova', async () => {
    identities = [{ offerId: offer.id, consumerIdentityId: null, _count: { _all: 1 } }];
    expect((await eligibility('verified-a')).get(offer.id)?.code).toBe('HISTORY_REVIEW_REQUIRED');
  });
  it('aplica o limite global mesmo para uma identidade nova', async () => {
    totals = [{ offerId: offer.id, _count: { _all: 10 } }];
    expect((await eligibility('verified-a')).get(offer.id)?.code).toBe('LIMIT_REACHED');
  });
  it('conta apenas reservas e consumos, sem liberar pagamento somente pelo relógio', async () => {
    await eligibility('verified-a');
    for (const [call] of tx.storeOfferUsage.groupBy.mock.calls) {
      expect(call.where).toMatchObject({ ...scope, status: { in: ['RESERVED', 'CONSUMED'] } });
      expect(call.where).not.toHaveProperty('expiresAt');
    }
  });
  it('trava as ofertas antes de conferir a cota na transação de criação', async () => {
    await assertOfferUsageAvailable(tx as never, scope, [offer], 'verified-a');
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.storeOfferUsage.groupBy.mock.invocationCallOrder[0],
    );
    expect(tx.$queryRaw.mock.calls[0][0].join('')).toContain('ORDER BY "id" FOR UPDATE');
    identities = [{ offerId: offer.id, consumerIdentityId: 'verified-a', _count: { _all: 1 } }];
    await expect(
      assertOfferUsageAvailable(tx as never, scope, [offer], 'verified-a'),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
  it('não faz consultas de cota para ofertas sem limites', async () => {
    expect(
      (await getOfferUsageEligibility(tx as never, scope, [{ id: 'unlimited' }], null)).size,
    ).toBe(0);
    expect(tx.storeOfferUsage.groupBy).not.toHaveBeenCalled();
  });
});
