'use server';

import { updateTag } from 'next/cache';
import { z } from 'zod';

import { EXTRA_PREP_DURATIONS, EXTRA_PREP_MINUTES } from '@/domain/orders/prep-time';
import { triggerCatalogStockUpdated } from '@/lib/pusher/server';
import { CACHE_TAGS } from '@/server/cache';
import { actionError, actionSuccess, ValidationError, type ActionResult } from '@/server/errors';
import { Permission } from '@/server/permissions';
import { applyExtraPrep, endExtraPrep, getExtraPrep } from '@/server/services/extra-prep.service';
import { requireActiveStoreContext } from '@/server/services/store-context.service';
import type { ExtraPrepDto } from '@/types/extra-prep';

const storeSchema = z.object({ storeId: z.string().min(1).max(64) });
const applySchema = storeSchema.extend({
  minutes: z.union(EXTRA_PREP_MINUTES.map((minutes) => z.literal(minutes))),
  duration: z.enum(EXTRA_PREP_DURATIONS),
});

/** A loja que a tela mostra precisa ser a ativa: outra aba pode ter trocado. */
async function authorize<T extends { storeId: string }>(schema: z.ZodType<T>, input: unknown) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ValidationError();
  const { session, store } = await requireActiveStoreContext(
    Permission.ADD_PREP_TIME,
    parsed.data.storeId,
  );
  return {
    data: parsed.data,
    actor: { tenantId: session.tenantId, storeId: store.id, userId: session.userId },
  };
}

async function publish(storeId: string, slug: string) {
  updateTag(CACHE_TAGS.store(storeId));
  updateTag(CACHE_TAGS.storeSlug(slug));
  await triggerCatalogStockUpdated(storeId, 'EXTRA_PREP_CHANGED');
}

export async function getExtraPrepAction(input: unknown): Promise<ActionResult<ExtraPrepDto>> {
  try {
    const { actor } = await authorize(storeSchema, input);
    return actionSuccess(await getExtraPrep(actor));
  } catch (error) {
    return actionError(error);
  }
}

export async function applyExtraPrepAction(
  input: unknown,
): Promise<ActionResult<{ minutes: number; until: string }>> {
  try {
    const { actor, data } = await authorize(applySchema, input);
    const { slug, ...applied } = await applyExtraPrep(actor, data);
    await publish(actor.storeId, slug);
    return actionSuccess(applied);
  } catch (error) {
    return actionError(error);
  }
}

export async function endExtraPrepAction(input: unknown): Promise<ActionResult<null>> {
  try {
    const { actor } = await authorize(storeSchema, input);
    const { slug } = await endExtraPrep(actor);
    await publish(actor.storeId, slug);
    return actionSuccess(null);
  } catch (error) {
    return actionError(error);
  }
}
