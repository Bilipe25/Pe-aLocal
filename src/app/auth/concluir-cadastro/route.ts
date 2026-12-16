import { NextResponse, type NextRequest } from 'next/server';

import { createClient } from '@/lib/supabase/server';
import { completeSelfSignup } from '@/server/services/self-signup.service';

/**
 * GET /auth/concluir-cadastro
 *
 * Destino do link de confirmação do e-mail: cria estabelecimento, loja e o
 * teste grátis e leva o lojista para o painel.
 */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    return NextResponse.redirect(new URL('/login?cadastro=confirmado', request.url));
  }

  try {
    const result = await completeSelfSignup(data.user);
    if (result.status === 'CREATED' || result.status === 'ALREADY_PROVISIONED') {
      const destination = result.status === 'CREATED' ? '/dashboard?boas-vindas=1' : '/dashboard';
      return NextResponse.redirect(new URL(destination, request.url));
    }
    if (result.status === 'EMAIL_NOT_CONFIRMED') {
      return NextResponse.redirect(new URL('/login?cadastro=pendente', request.url));
    }
    return NextResponse.redirect(new URL('/access-pending', request.url));
  } catch (error) {
    console.error('[SELF_SIGNUP_COMPLETE_FAILED]', {
      message: error instanceof Error ? error.message : 'unknown',
    });
    return NextResponse.redirect(new URL('/login?error=cadastro', request.url));
  }
}
