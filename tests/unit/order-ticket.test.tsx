import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CourierTicket, KitchenTicket } from '@/features/printing/order-ticket';
import type { OrderTicketDTO } from '@/types/order-ticket';

const delivery: NonNullable<OrderTicketDTO['delivery']> = {
  customerName: 'Ana',
  customerPhone: '(85) 90000-0000',
  fullAddress: 'Endereço antigo completo',
  street: 'Rua das Flores',
  number: '10',
  complement: 'Apto 2',
  neighborhood: 'Centro',
  city: 'Fortaleza',
  state: 'CE',
  postalCode: '60000000',
  reference: 'Ao lado da padaria',
  total: 4590,
  paymentMethod: 'CASH',
  paymentStatus: 'PENDING',
  changeFor: 10000,
};

const ticket: OrderTicketDTO = {
  id: 'order-1',
  orderNumber: 42,
  storeName: 'Lanchonete',
  timeZone: 'America/Fortaleza',
  status: 'CONFIRMED',
  modality: 'DELIVERY',
  tableLabel: null,
  createdAt: '2026-12-22T22:30:00.000Z',
  scheduledFor: null,
  notes: 'Tocar a campainha',
  items: [
    {
      id: 'item-1',
      name: 'X-Burger',
      quantity: 2,
      notes: 'Sem cebola',
      combo: null,
      options: [{ id: 'option-1', name: 'Bacon', groupName: 'Adicionais' }],
    },
  ],
  delivery,
};

const text = (container: HTMLElement) =>
  (container.textContent ?? '').replaceAll(String.fromCharCode(160), ' ');

describe('via da cozinha', () => {
  it('mostra o preparo e não mostra dados do cliente', () => {
    const { container } = render(<KitchenTicket ticket={ticket} />);
    expect(screen.getByText('#42')).toBeInTheDocument();
    expect(screen.getByText('ENTREGA')).toBeInTheDocument();
    expect(text(container)).toContain('2× X-Burger');
    expect(text(container)).toContain('+ Adicionais: Bacon');
    expect(text(container)).toContain('OBS.: Sem cebola');
    // Horário da loja, não do aparelho nem UTC.
    expect(text(container)).toContain('22/12, 19:30');
    for (const secret of ['Ana', '90000', 'Rua das Flores', '45,90']) {
      expect(text(container)).not.toContain(secret);
    }
  });

  it('identifica mesa, agendamento e pedido que não vale para preparo', () => {
    const { container } = render(
      <KitchenTicket
        ticket={{
          ...ticket,
          modality: 'DINE_IN',
          delivery: null,
          tableLabel: 'Mesa 5',
          status: 'CANCELLED',
          scheduledFor: '2026-12-23T23:00:00.000Z',
        }}
      />,
    );
    expect(screen.getByText('MESA 5')).toBeInTheDocument();
    expect(screen.getByText('PEDIDO CANCELADO')).toBeInTheDocument();
    expect(text(container)).toContain('AGENDADO: 23/12, 20:00');
  });
});

describe('via do entregador', () => {
  it('mostra contato, endereço com referência e troco', () => {
    const { container } = render(<CourierTicket ticket={ticket} delivery={delivery} />);
    const content = text(container);
    for (const expected of [
      'Ana',
      '(85) 90000-0000',
      'Rua das Flores, 10',
      'Apto 2',
      'CEP 60000-000',
      'Referência: Ao lado da padaria',
      'Total: R$ 45,90',
      'COBRAR NA ENTREGA',
      'Levar de troco: R$ 54,10',
    ]) {
      expect(content).toContain(expected);
    }
  });

  it('avisa que já foi pago, sem pedir troco', () => {
    const { container } = render(
      <CourierTicket ticket={ticket} delivery={{ ...delivery, paymentStatus: 'PAID' }} />,
    );
    expect(text(container)).toContain('JÁ PAGO · NÃO COBRAR');
    expect(text(container)).not.toContain('troco');
  });

  it('usa o endereço em linha única quando faltam os campos separados', () => {
    const { container } = render(
      <CourierTicket ticket={ticket} delivery={{ ...delivery, street: null, number: null }} />,
    );
    expect(text(container)).toContain('Endereço antigo completo');
  });
});
