import { NextResponse } from 'next/server';
import { z } from 'zod';

import { requireTenantStoreAccess } from '@/server/auth';
import { AuthenticationError, errorToResponse, ValidationError } from '@/server/errors';
import { Permission } from '@/server/permissions';
import { rememberActiveStore } from '@/server/services/store-context.service';

const storeIdSchema = z.string().uuid();

/** Destino do aviso de chamado: seleciona a loja certa e abre o Salão. */
export async function GET(request: Request) {
  try {
    const parsed = storeIdSchema.safeParse(new URL(request.url).searchParams.get('store'));
    if (!parsed.success) throw new ValidationError('Destino do Salão inválido.');
    const { store } = await requireTenantStoreAccess(parsed.data, Permission.VIEW_DINING_ROOM);
    await rememberActiveStore(store.id);
    const response = NextResponse.redirect(new URL('/dashboard/dining-room', request.url), 303);
    response.headers.set('Cache-Control', 'private, no-store, max-age=0');
    return response;
  } catch (error) {
    if (error instanceof AuthenticationError) {
      const url = new URL(request.url);
      const destination = new URL('/login', request.url);
      destination.searchParams.set('redirect', `${url.pathname}${url.search}`);
      return NextResponse.redirect(destination, 303);
    }
    return errorToResponse(error);
  }
}
