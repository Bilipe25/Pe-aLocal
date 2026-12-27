'use server';

import { updateTag } from 'next/cache';
import { z } from 'zod';

import type { LoyaltyProgramInput } from '@/schemas/loyalty';
import { CACHE_TAGS } from '@/server/cache';
import { actionError, actionSuccess, type ActionResult } from '@/server/errors';
import { saveLoyaltyProgram, setLoyaltyProgramActive } from '@/server/services/loyalty.service';

export async function saveLoyaltyProgramAction(input: LoyaltyProgramInput): Promise<ActionResult> {
  try {
    const program = await saveLoyaltyProgram(input);
    // A faixa de benefícios do cardápio anuncia a fidelidade ativa.
    updateTag(CACHE_TAGS.offers(program.storeId));
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}

export async function setLoyaltyActiveAction(isActive: boolean): Promise<ActionResult> {
  try {
    const program = await setLoyaltyProgramActive(z.boolean().parse(isActive));
    updateTag(CACHE_TAGS.offers(program.storeId));
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}
