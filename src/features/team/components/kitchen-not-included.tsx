import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

function NotIncluded({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="bg-warning-light text-warning mt-3 flex items-start gap-2 rounded-xl p-3 text-sm"
    >
      <TriangleAlert className="size-5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** O papel Cozinha só abre a Tela da cozinha; sem ela no plano, a pessoa não vê nada. */
export function KitchenNotIncluded() {
  return (
    <NotIncluded>
      O plano da loja não inclui a Tela da cozinha. Esta pessoa entra, mas não vê os pedidos.
    </NotIncluded>
  );
}

/** O papel Garçom só abre as mesas, que dependem do PDV e do QR Code nas mesas. */
export function TablesNotIncluded() {
  return (
    <NotIncluded>
      O plano da loja não inclui PDV e mesas. Esta pessoa entra, mas não consegue atender.
    </NotIncluded>
  );
}
