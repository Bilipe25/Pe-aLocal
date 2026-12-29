'use server';

import { updateTag } from 'next/cache';
import { z } from 'zod';

import { triggerCatalogStockUpdated } from '@/lib/pusher/server';
import { CACHE_TAGS } from '@/server/cache';
import { actionError, actionSuccess, ValidationError, type ActionResult } from '@/server/errors';
import { Permission } from '@/server/permissions';
import {
  listOptionStock,
  pauseOptionsToday,
  resumeOptions,
} from '@/server/services/option-stock.service';
import { requireActiveStoreContext } from '@/server/services/store-context.service';
import type { OptionStockListDto, PauseOptionsResultDto } from '@/types/option-stock';

const storeId = z.string().min(1).max(64);
const optionIds = z.array(z.string().uuid()).min(1).max(2_000);
const listSchema = z.object({ storeId });
const pauseSchema = z.object({ storeId, optionIds, confirmed: z.boolean() });
const resumeSchema = z.object({ storeId, optionIds, reason: z.enum(['ARRIVED', 'UNDO']) });

/** A loja que a tela mostra precisa ser a ativa: outra aba pode ter trocado. */
async function authorize<T extends { storeId: string }>(schema: z.ZodType<T>, input: unknown) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ValidationError();
  const { session, store } = await requireActiveStoreContext(
    Permission.MARK_OPTIONS_OUT_TODAY,
    parsed.data.storeId,
  );
  return {
    data: parsed.data,
    actor: { tenantId: session.tenantId, storeId: store.id, userId: session.userId },
  };
}

async function publish(changedStoreId: string) {
  updateTag(CACHE_TAGS.catalog(changedStoreId));
  await triggerCatalogStockUpdated(changedStoreId);
}

export async function listOptionStockAction(
  input: unknown,
): Promise<ActionResult<OptionStockListDto>> {
  try {
    const { actor } = await authorize(listSchema, input);
    return actionSuccess(await listOptionStock(actor));
  } catch (error) {
    return actionError(error);
  }
}

export async function pauseOptionsTodayAction(
  input: unknown,
): Promise<ActionResult<PauseOptionsResultDto>> {
  try {
    const { actor, data } = await authorize(pauseSchema, input);
    const result = await pauseOptionsToday(actor, data);
    if (result.status === 'PAUSED') await publish(actor.storeId);
    return actionSuccess(result);
  } catch (error) {
    return actionError(error);
  }
}

export async function resumeOptionsAction(input: unknown): Promise<ActionResult<{ name: string }>> {
  try {
    const { actor, data } = await authorize(resumeSchema, input);
    const result = await resumeOptions(actor, data);
    await publish(actor.storeId);
    return actionSuccess(result);
  } catch (error) {
    return actionError(error);
  }
}
