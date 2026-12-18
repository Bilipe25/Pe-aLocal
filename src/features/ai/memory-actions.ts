'use server';

import { actionError, actionSuccess, type ActionResult } from '@/server/errors';
import { Permission } from '@/server/permissions';
import { saveAiFeedback } from '@/server/services/ai-feedback.service';
import {
  addStoreMemory,
  listStoreMemories,
  removeStoreMemory,
} from '@/server/services/ai-memory.service';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

export interface StoreMemoryDto {
  id: string;
  text: string;
  createdAt: string;
}

function toDto(item: { id: string; text: string; createdAt: Date }): StoreMemoryDto {
  return { id: item.id, text: item.text, createdAt: item.createdAt.toISOString() };
}

export async function listStoreMemoriesAction(): Promise<ActionResult<StoreMemoryDto[]>> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.VIEW_BASIC_REPORTS);
    return actionSuccess((await listStoreMemories(session.tenantId, store.id)).map(toDto));
  } catch (error) {
    return actionError(error);
  }
}

/** Só o dono muda o que a IA lembra (vale para todas as respostas da loja). */
export async function addStoreMemoryAction(
  text: string,
  expectedStoreId: string,
): Promise<ActionResult<StoreMemoryDto>> {
  try {
    const { session, store } = await requireActiveStoreContext(
      Permission.EDIT_STORE_GENERAL,
      expectedStoreId,
    );
    const item = await addStoreMemory(
      { tenantId: session.tenantId, storeId: store.id, userId: session.userId },
      text,
    );
    return actionSuccess(toDto(item));
  } catch (error) {
    return actionError(error);
  }
}

export async function removeStoreMemoryAction(
  id: string,
  expectedStoreId: string,
): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(
      Permission.EDIT_STORE_GENERAL,
      expectedStoreId,
    );
    if (typeof id !== 'string' || id.length > 64) throw new Error('Anotação inválida.');
    await removeStoreMemory({ tenantId: session.tenantId, storeId: store.id }, id);
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}

export async function sendAiFeedbackAction(input: unknown): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.VIEW_BASIC_REPORTS);
    await saveAiFeedback(
      { tenantId: session.tenantId, storeId: store.id, userId: session.userId },
      input,
    );
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}
