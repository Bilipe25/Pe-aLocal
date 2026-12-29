'use server';
import { revalidatePath } from 'next/cache';
import { changeMenuBanner } from '@/server/services/menu-banner.service';
import { actionSuccess, actionError, ValidationError } from '@/server/errors';
import type { MenuBannerCommand } from '@/schemas/menu-banner';
export async function updateMenuBanner(storeId: string, command: MenuBannerCommand) {
  try {
    if (command?.action === 'SAVE' && command.target?.kind === 'COUPON')
      throw new ValidationError('Banners de cupom ainda não disponíveis.');
    await changeMenuBanner(storeId, command);
    revalidatePath('/dashboard/offers');
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}
