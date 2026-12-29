'use server';
import { CACHE_TAGS } from '@/server/cache';
import { revalidatePath, updateTag } from 'next/cache';
import { changeMenuBanner } from '@/server/services/menu-banner.service';
import { actionSuccess, actionError } from '@/server/errors';
import type { MenuBannerCommand } from '@/schemas/menu-banner';
export async function updateMenuBanner(storeId: string, command: MenuBannerCommand) {
  try {
    const { slug } = await changeMenuBanner(storeId, command);
    updateTag(CACHE_TAGS.banners(storeId));
    updateTag(CACHE_TAGS.storeSlug(slug));
    revalidatePath('/' + slug);
    revalidatePath('/' + slug + '/mais');
    revalidatePath('/dashboard/offers');
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}
