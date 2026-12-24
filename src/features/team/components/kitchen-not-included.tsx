import { TriangleAlert } from 'lucide-react';

/** O papel Cozinha só abre a Tela da cozinha; sem ela no plano, a pessoa não vê nada. */
export function KitchenNotIncluded() {
  return (
    <p
      role="status"
      className="bg-warning-light text-warning mt-3 flex items-start gap-2 rounded-xl p-3 text-sm"
    >
      <TriangleAlert className="size-5 shrink-0" aria-hidden="true" />O plano da loja não inclui a
      Tela da cozinha. Esta pessoa entra, mas não vê os pedidos.
    </p>
  );
}
