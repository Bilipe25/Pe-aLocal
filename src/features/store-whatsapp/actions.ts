'use server';

import type {
  ActivateWhatsappMessageInput,
  SaveWhatsappMessageInput,
} from '@/schemas/store-whatsapp';
import { actionError, actionSuccess } from '@/server/errors';
import * as service from '@/server/services/store-whatsapp.service';

export async function saveStoreWhatsappMessageAction(
  storeId: string,
  input: SaveWhatsappMessageInput,
) {
  try {
    return actionSuccess(await service.saveStoreWhatsappMessage(storeId, input));
  } catch (error) {
    return actionError(error);
  }
}

export async function setStoreWhatsappMessageActivatedAction(
  storeId: string,
  input: ActivateWhatsappMessageInput,
) {
  try {
    return actionSuccess(await service.setStoreWhatsappMessageActivated(storeId, input));
  } catch (error) {
    return actionError(error);
  }
}

export async function dismissStoreWhatsappInviteAction(storeId: string) {
  try {
    await service.dismissStoreWhatsappInvite(storeId);
    return actionSuccess(null);
  } catch (error) {
    return actionError(error);
  }
}
