import { describe, expect, it, vi } from 'vitest';

import {
  createDiningRoomOperationalEvent,
  createLoyaltyNotificationEvent,
  processOperationalOutboxMessage,
} from '@/server/services/operational-outbox.service';

const eventId = '00000000-0000-4000-8000-000000000001';
const tenantId = '00000000-0000-4000-8000-000000000002';
const storeId = '00000000-0000-4000-8000-000000000003';
const sessionId = '00000000-0000-4000-8000-000000000004';
const tableId = '00000000-0000-4000-8000-000000000005';

describe('operational outbox', () => {
  it('persiste o evento do salão na transação de negócio', async () => {
    const create = vi.fn().mockResolvedValue({ id: eventId });
    const occurredAt = new Date('2026-08-24T18:00:00.000Z');

    await createDiningRoomOperationalEvent({ operationalOutboxEvent: { create } } as never, {
      tenantId,
      storeId,
      sessionId,
      tableId,
      eventType: 'DINING_SESSION_TRANSFERRED',
      reason: 'TRANSFERRED',
      version: 7,
      occurredAt,
    });

    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        aggregateType: 'DINING_SESSION',
        aggregateId: sessionId,
        aggregateVersion: 7,
        eventType: 'DINING_SESSION_TRANSFERRED',
        payload: {
          tableId,
          sessionId,
          reason: 'TRANSFERRED',
          version: 7,
          occurredAt: occurredAt.toISOString(),
        },
      }),
      select: { id: true },
    });
  });

  describe('registro do prêmio da Fidelidade', () => {
    type StoredEvent = { aggregateId: string; eventType: string; aggregateVersion: number };

    // Imita a chave única do banco: prêmio + tipo + versão não se repetem.
    function loyaltyTx(events: StoredEvent[]) {
      return {
        consumerCommunicationPreference: { findUnique: vi.fn().mockResolvedValue(null) },
        operationalOutboxEvent: {
          findFirst: vi.fn(async ({ where }: { where: Partial<StoredEvent> }) => {
            const [latest] = events
              .filter(
                (event) =>
                  event.aggregateId === where.aggregateId && event.eventType === where.eventType,
              )
              .sort((left, right) => right.aggregateVersion - left.aggregateVersion);
            return latest ?? null;
          }),
          create: vi.fn(async ({ data }: { data: StoredEvent }) => {
            const repeated = events.some(
              (event) =>
                event.aggregateId === data.aggregateId &&
                event.eventType === data.eventType &&
                event.aggregateVersion === data.aggregateVersion,
            );
            if (repeated) throw new Error('P2002');
            events.push(data);
            return { id: eventId };
          }),
        },
      } as never;
    }
    const base = { tenantId, storeId, consumerIdentityId: 'identity-a', rewardId: 'reward-a' };

    it('numera cada uso, para o prêmio devolvido poder ser usado de novo', async () => {
      const events: StoredEvent[] = [];
      const tx = loyaltyTx(events);
      const redeemed = { ...base, eventType: 'LOYALTY_REWARD_REDEEMED' as const };

      await createLoyaltyNotificationEvent(tx, redeemed);
      await createLoyaltyNotificationEvent(tx, redeemed);
      await createLoyaltyNotificationEvent(tx, redeemed);
      await createLoyaltyNotificationEvent(tx, { ...redeemed, rewardId: 'reward-b' });

      expect(events.map((event) => [event.aggregateId, event.aggregateVersion])).toEqual([
        ['reward-a', 1],
        ['reward-a', 2],
        ['reward-a', 3],
        ['reward-b', 1],
      ]);
    });

    it('continua registrando a conquista uma vez só', async () => {
      const tx = loyaltyTx([]);
      const earned = { ...base, eventType: 'LOYALTY_REWARD_EARNED' as const };

      await createLoyaltyNotificationEvent(tx, earned);

      await expect(createLoyaltyNotificationEvent(tx, earned)).rejects.toThrow('P2002');
    });
  });

  it('publica uma vez e confirma somente o claim adquirido', async () => {
    const current = {
      id: eventId,
      storeId,
      aggregateId: sessionId,
      aggregateVersion: 7,
      eventType: 'DINING_SESSION_TRANSFERRED',
      schemaVersion: 1,
      status: 'PENDING',
      attempts: 0,
      availableAt: new Date(0),
      lockedAt: null,
      payload: {
        tableId,
        sessionId,
        reason: 'TRANSFERRED',
        version: 7,
        occurredAt: '2026-08-24T18:00:00.000Z',
      },
    };
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const db = {
      operationalOutboxEvent: {
        findUnique: vi.fn().mockResolvedValue(current),
        updateManyAndReturn: vi.fn().mockResolvedValue([{ attempts: 1 }]),
        updateMany,
      },
    };
    const publisher = { publish: vi.fn().mockResolvedValue(undefined) };

    const result = await processOperationalOutboxMessage(
      db as never,
      publisher,
      { eventId, schemaVersion: 1, stream: 'OPERATIONAL' },
      1,
      'queue-message-1',
    );

    expect(result).toEqual({ action: 'ack', eventId });
    expect(publisher.publish).toHaveBeenCalledWith(
      expect.objectContaining({ id: eventId, storeId, eventType: 'DINING_SESSION_TRANSFERRED' }),
    );
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'PROCESSED' }) }),
    );
  });
});
