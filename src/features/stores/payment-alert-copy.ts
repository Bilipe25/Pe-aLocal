/**
 * Textos dos alertas de pagamento online em linguagem do lojista: o que
 * aconteceu e o que fazer. Os códigos vêm de `payment-provider-alert.service`.
 */
export interface PaymentAlertCopy {
  title: string;
  action: string;
}

const copyByCode: Record<string, PaymentAlertCopy> = {
  ORDER_CREATE_REJECTED: {
    title: 'O Mercado Pago recusou gerar um Pix',
    action:
      'O pedido foi cancelado e o cliente pode refazê-lo. Se acontecer de novo, confira a conta conectada e o Pix no app do Mercado Pago.',
  },
  PAID_AFTER_LOCAL_FINAL_STATE: {
    title: 'Pix recebido em um pedido que já estava cancelado',
    action:
      'O cliente pagou, mas o pedido não está ativo. Fale com o cliente e devolva o valor pelo app do Mercado Pago, ou combine a entrega e registre o pedido de novo.',
  },
  NON_MONOTONIC_AFTER_PAID: {
    title: 'Um Pix pago mudou de situação no Mercado Pago',
    action: 'Confira o pagamento no app do Mercado Pago antes de preparar ou entregar o pedido.',
  },
  NON_MONOTONIC_AFTER_REFUND: {
    title: 'Um Pix já devolvido mudou de situação no Mercado Pago',
    action: 'Confira o pagamento no app do Mercado Pago.',
  },
  REFUND_WITHOUT_PAID: {
    title: 'Devolução de um Pix que não aparecia como pago',
    action: 'Confira o pedido e o pagamento no app do Mercado Pago.',
  },
  AMOUNT_MISMATCH: {
    title: 'Valor da cobrança diferente do valor do pedido',
    action:
      'Não prepare o pedido antes de conferir o valor cobrado no app do Mercado Pago. Se precisar, chame o suporte.',
  },
  PAID_AMOUNT_MISMATCH: {
    title: 'Valor pago diferente do valor do pedido',
    action:
      'O pedido não foi liberado automaticamente. Confira quanto entrou no app do Mercado Pago e combine a diferença com o cliente.',
  },
  PARTIAL_REFUND: {
    title: 'Parte do Pix foi devolvida',
    action:
      'O pedido continua como pago. Confira no app do Mercado Pago quanto foi devolvido e ajuste o pedido com o cliente.',
  },
  CHARGEBACK: {
    title: 'Pagamento contestado',
    action:
      'O cliente ou o banco contestou este pagamento. Abra o app do Mercado Pago para acompanhar e enviar comprovantes da entrega.',
  },
  INCOMPATIBLE_PROVIDER_TRANSITION: {
    title: 'Situação do Pix diferente da situação do pedido',
    action: 'Confira o pedido e o pagamento no app do Mercado Pago.',
  },
  UNMAPPED_STATUS: {
    title: 'Situação do Pix desconhecida',
    action:
      'O Mercado Pago informou uma situação que o sistema ainda não reconhece. Confira o pagamento no app do Mercado Pago.',
  },
  PROVIDER_SCOPE_MISMATCH: {
    title: 'Pagamento de outra conta Mercado Pago',
    action: 'A cobrança não pertence à conta conectada. Chame o suporte.',
  },
  EXPIRY_UNCONFIRMED: {
    title: 'Pedido encerrado sem confirmação do Mercado Pago',
    action:
      'O prazo do Pix passou e não foi possível confirmar o cancelamento no Mercado Pago. Confira no app se o cliente pagou; se pagou, devolva o valor ou registre o pedido de novo.',
  },
  CONNECTION_REAUTH_REQUIRED: {
    title: 'Reconecte a conta do Mercado Pago',
    action:
      'A autorização da conta venceu ou foi recusada. Enquanto isso os pedidos usam o Pix manual. Clique em "Reconectar" nesta tela.',
  },
  CONNECTION_REFRESH_FAILING: {
    title: 'Pix automático fora do ar por instabilidade',
    action:
      'Não foi possível renovar o acesso ao Mercado Pago. O sistema tenta de novo sozinho a cada 10 minutos; enquanto isso os pedidos usam o Pix manual.',
  },
  CANCEL_AFTER_REFUND_FAILED: {
    title: 'Reembolso confirmado, mas o pedido não foi cancelado',
    action:
      'O Mercado Pago confirmou a devolução do Pix, mas o pedido mudou no meio do caminho. Abra o pedido e cancele por aqui.',
  },
  WEBHOOK_NO_CONNECTION: {
    title: 'Aviso do Mercado Pago sem conta conectada',
    action: 'Um pagamento chegou para uma conta que não está mais conectada.',
  },
  WEBHOOK_ORDER_NOT_MATCHED: {
    title: 'Aviso do Mercado Pago sem pedido correspondente',
    action: 'Um pagamento chegou e não foi encontrado o pedido dele.',
  },
  WEBHOOK_RETRIES_EXHAUSTED: {
    title: 'Avisos do Mercado Pago não processados',
    action: 'Um aviso de pagamento falhou várias vezes. Verifique a integração.',
  },
};

export function paymentAlertCopy(code: string): PaymentAlertCopy {
  return (
    copyByCode[code] ?? {
      title: 'Pagamento online precisa de atenção',
      action: 'Confira o pagamento no app do Mercado Pago.',
    }
  );
}
