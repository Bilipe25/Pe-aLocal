import { EmptyState } from '@/components/shared/empty-state';

export function CustomersRestricted() {
  return (
    <EmptyState
      title="Disponível para proprietários e gerentes"
      description="A tela de clientes mostra telefones e endereços, por isso só proprietários e gerentes podem abrir. Peça acesso a quem administra a loja."
      actionLabel="Voltar ao painel"
      actionHref="/dashboard"
    />
  );
}
