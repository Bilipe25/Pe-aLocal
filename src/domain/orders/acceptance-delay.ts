/**
 * Aviso ao cliente quando a loja demora a aceitar o pedido. Nada é cancelado
 * automaticamente: o cliente só fica sabendo e pode falar com a loja.
 */
export const ACCEPTANCE_DELAY_NOTICE_MINUTES = 10;

export function shouldShowAcceptanceDelayNotice(
  state: { status: string; statusChangedAt: string; estimate?: { scheduled?: boolean } | null },
  now: number,
) {
  if (state.status !== 'PENDING') return false;
  // Agendados podem ser aceitos mais perto do horário escolhido.
  if (state.estimate?.scheduled) return false;
  if (!now) return false;
  const waitingMs = now - Date.parse(state.statusChangedAt);
  return waitingMs >= ACCEPTANCE_DELAY_NOTICE_MINUTES * 60_000;
}
