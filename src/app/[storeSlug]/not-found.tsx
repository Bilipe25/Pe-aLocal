import type { Metadata } from 'next';

import { PublicNotFoundState } from '@/components/public-not-found-state';

export const metadata: Metadata = {
  // Vale para loja inexistente e para página inexistente de uma loja que existe
  // (ex.: /loja/loyalty); o layout já usa "Loja não encontrada" quando é o caso.
  title: 'Página não encontrada',
  robots: { index: false, follow: false },
};

export default function StorefrontNotFound() {
  return <PublicNotFoundState />;
}
