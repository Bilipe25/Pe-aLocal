'use client';

import { useCallback, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { startNavigationProgress } from '@/lib/navigation/navigation-progress';

export interface NavigateOptions {
  replace?: boolean;
  /** Também atualiza os dados das partes que não trocam (menu, contadores). */
  refresh?: boolean;
  scroll?: boolean;
}

/**
 * Troca de tela por código (depois de salvar, de enviar o pedido…) com o mesmo
 * retorno de um clique: a barra do topo aparece na hora e `isNavigating` fica
 * ligado até a tela nova estar na tela. Use-o para manter o botão em
 * "Salvando…" em vez de ele voltar ao normal enquanto a próxima tela carrega.
 */
export function useNavigationTransition() {
  const router = useRouter();
  const [isNavigating, startTransition] = useTransition();

  const navigate = useCallback(
    (href: string, options: NavigateOptions = {}) => {
      startNavigationProgress(href);
      startTransition(() => {
        const extra = options.scroll === undefined ? [] : [{ scroll: options.scroll }];
        if (options.replace) router.replace(href, ...extra);
        else router.push(href, ...extra);
        if (options.refresh) router.refresh();
      });
    },
    [router],
  );

  return { navigate, isNavigating, router };
}
