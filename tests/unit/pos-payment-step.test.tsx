// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PosPaymentStep } from '@/features/pos/components/pos-payment-step';

type Props = Parameters<typeof PosPaymentStep>[0];
const onConfirm = vi.fn();
function open(props: Partial<Props> = {}) {
  const element = (more: Partial<Props> = {}) => (
    <PosPaymentStep
      kind="receive"
      methods={['CASH', 'PIX', 'CARD_IN_PERSON']}
      total={4390}
      totalReady
      blocked={false}
      sending={false}
      canConfirmPayment
      pixPayload="codigo-pix"
      pixKey="loja@exemplo.com"
      summary="3 itens · Retirada"
      alerts={null}
      onBack={vi.fn()}
      onConfirm={onConfirm}
      {...props}
      {...more}
    />
  );
  const view = render(element());
  return { update: (more: Partial<Props>) => view.rerender(element(more)) };
}
const pick = (name: string | RegExp) => fireEvent.click(screen.getByRole('radio', { name }));
const main = () => document.querySelector<HTMLButtonElement>('[data-pos-finalize]')!;
const enter = (target: Element) => fireEvent.keyDown(target, { key: 'Enter' });

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('receber na retirada', () => {
  it('nada vem marcado, e o dinheiro só libera depois de dizer quanto o cliente deu', () => {
    open();
    expect(screen.getAllByRole('radio').some((radio) => (radio as HTMLInputElement).checked)).toBe(
      false,
    );
    expect(main()).toBeDisabled();
    pick('Dinheiro');
    expect(main()).toBeDisabled();
    expect(screen.getByText('Marque quanto o cliente deu.')).toBeVisible();
    pick('Certinho');
    expect(main()).toBeEnabled();
    expect(main()).toHaveTextContent(/Recebi R\$\s43,90/);
    fireEvent.click(main());
    expect(onConfirm).toHaveBeenCalledWith({ method: 'CASH', paidNow: true, changeFor: undefined });
  });

  it('nota maior mostra o troco; "Outro" menor diz quanto falta e trava', () => {
    open();
    pick('Dinheiro');
    pick(/^R\$\s50$/);
    expect(screen.getByRole('status')).toHaveTextContent(/Troco\s*R\$\s6,10/);
    fireEvent.click(main());
    expect(onConfirm).toHaveBeenLastCalledWith({ method: 'CASH', paidNow: true, changeFor: 5000 });
    pick('Outro');
    expect(main()).toBeDisabled();
    const field = screen.getByLabelText('Valor recebido (R$)');
    fireEvent.change(field, { target: { value: '40' } });
    expect(screen.getByRole('status')).toHaveTextContent(/Falta\s*R\$\s3,90/);
    expect(main()).toBeDisabled();
    fireEvent.change(field, { target: { value: 'abc' } });
    expect(screen.getByRole('status')).toHaveTextContent('Valor inválido');
    expect(main()).toBeDisabled();
    fireEvent.change(field, { target: { value: '43,90' } });
    expect(main()).toBeEnabled();
  });

  it('total que sobe depois da escolha: a nota continua à vista e diz quanto falta', () => {
    const { update } = open();
    pick('Dinheiro');
    pick(/^R\$\s50$/);
    update({ total: 6000 });
    expect(screen.getByRole('radio', { name: /^R\$\s50$/ })).toBeChecked();
    expect(screen.getByRole('status')).toHaveTextContent(/Falta\s*R\$\s10,00/);
    expect(main()).toBeDisabled();
  });

  it('Pix mostra o QR Code e deixa enviar para receber depois', () => {
    open();
    pick('Pix');
    expect(screen.getByRole('img', { name: /QR Code Pix de R\$\s43,90/ })).toBeVisible();
    expect(screen.getByText('Confira no app do banco se o Pix caiu.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar e receber depois' }));
    expect(onConfirm).toHaveBeenLastCalledWith({
      method: 'PIX',
      paidNow: false,
      changeFor: undefined,
    });
    fireEvent.click(main());
    expect(onConfirm).toHaveBeenLastCalledWith({
      method: 'PIX',
      paidNow: true,
      changeFor: undefined,
    });
  });

  it('valor de dinheiro não vai junto quando a pessoa troca para cartão', () => {
    open();
    pick('Dinheiro');
    pick(/^R\$\s100$/);
    pick('Cartão');
    expect(screen.getByText(/na maquininha/)).toBeVisible();
    fireEvent.click(main());
    expect(onConfirm).toHaveBeenCalledWith({
      method: 'CARD_IN_PERSON',
      paidNow: true,
      changeFor: undefined,
    });
  });
});

describe('Enter', () => {
  it('confirma com o foco na escolha, nunca em campo ou outro botão', () => {
    open();
    pick('Dinheiro');
    pick('Outro');
    const field = screen.getByLabelText('Valor recebido (R$)');
    fireEvent.change(field, { target: { value: '50' } });
    enter(field);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(main()).toHaveFocus();
    enter(screen.getByRole('button', { name: 'Voltar ao pedido' }));
    const search = document.body.appendChild(document.createElement('input'));
    enter(search);
    search.remove();
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Enter', repeat: true });
    expect(onConfirm).not.toHaveBeenCalled();
    enter(screen.getByRole('radio', { name: 'Outro' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('não confirma com o botão travado', () => {
    open({ blocked: true });
    pick('Cartão');
    enter(document.body);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe('receber depois', () => {
  it('pergunta como o cliente deve pagar e não marca como pago nem pede troco', () => {
    open({ kind: 'later' });
    expect(screen.getByRole('group', { name: 'Como o cliente deve pagar?' })).toBeVisible();
    expect(main()).toBeDisabled();
    pick('Dinheiro');
    expect(screen.queryByRole('radio', { name: 'Certinho' })).toBeNull();
    expect(main()).toHaveTextContent('Enviar pedido');
    fireEvent.click(main());
    expect(onConfirm).toHaveBeenCalledWith({
      method: 'CASH',
      paidNow: false,
      changeFor: undefined,
    });
  });
});

describe('entrega', () => {
  const delivery = { kind: 'delivery', methods: ['CASH', 'PIX', 'CARD_ON_DELIVERY'] } as const;
  it('dinheiro e cartão não contam como recebidos', () => {
    open({ ...delivery, methods: [...delivery.methods] });
    pick('Dinheiro');
    pick(/^R\$\s100$/);
    expect(screen.getByRole('status')).toHaveTextContent(/Levar de troco\s*R\$\s56,10/);
    fireEvent.click(main());
    expect(onConfirm).toHaveBeenLastCalledWith({
      method: 'CASH',
      paidNow: false,
      changeFor: 10000,
    });
    pick('Cartão');
    expect(main()).toHaveTextContent('Enviar pedido');
    fireEvent.click(main());
    expect(onConfirm).toHaveBeenLastCalledWith({
      method: 'CARD_ON_DELIVERY',
      paidNow: false,
      changeFor: undefined,
    });
  });

  it('Pix pode ser confirmado, menos por quem não recebe pagamentos', () => {
    open({ ...delivery, methods: [...delivery.methods] });
    pick('Pix');
    fireEvent.click(main());
    expect(onConfirm.mock.lastCall![0]).toMatchObject({ method: 'PIX', paidNow: true });
    cleanup();
    open({ ...delivery, methods: [...delivery.methods], canConfirmPayment: false });
    pick('Pix');
    expect(main()).toHaveTextContent('Enviar pedido');
    fireEvent.click(main());
    expect(onConfirm.mock.lastCall![0]).toMatchObject({ method: 'PIX', paidNow: false });
  });
});
