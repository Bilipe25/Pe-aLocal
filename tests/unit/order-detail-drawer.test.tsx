import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render as renderBase, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  formatDeliveryAddressForOperations,
  OrderDetailModal,
} from '@/components/dashboard/order-detail-modal';
import { describePrint, orderProgressEvents } from '@/components/dashboard/order-progress';
import type { OrderDetailsDTO } from '@/types/order-query';

function render(ui: ReactElement) {
  return renderBase(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
}

const useOrderDetailsMock = vi.fn();
const useOrderHistoryMock = vi.fn();

vi.mock('@/hooks/use-orders', () => ({
  useOrderDetails: (...args: unknown[]) => useOrderDetailsMock(...args),
  useOrderHistory: (...args: unknown[]) => useOrderHistoryMock(...args),
}));

vi.mock('@/components/dashboard/status-actions', () => ({
  useOrderActions: () => ({ canCancelFromMenu: true, openCancel: vi.fn(), dialogs: null }),
  OrderFooterActions: () => null,
  OrderPaymentActions: () => null,
}));

vi.mock('@/components/dashboard/internal-order-notes', () => ({
  InternalOrderNotes: () => null,
}));

const baseProps = {
  storeId: 'store-1',
  authorizationScope: 'tenant-1:store-1:OWNER',
  timeZone: 'America/Fortaleza',
};

const details = {
  id: 'order-1',
  orderNumber: 1042,
  customer: { name: 'Mariana Souza', phone: null },
  modality: 'PICKUP',
  diningTable: { label: null },
  delivery: {
    address: null,
    zoneName: null,
    street: null,
    number: null,
    neighborhood: null,
    city: null,
    state: null,
    postalCode: null,
  },
  items: [],
  totals: { subtotal: 6_890, discount: 0, deliveryFee: 0, total: 6_890, adjustments: [] },
  payment: {
    method: 'PIX',
    status: 'PENDING',
    changeFor: null,
    change: null,
    amount: null,
    paidAt: null,
    reportedAt: null,
    failedAt: null,
    failureReasonCode: null,
    cancelledAt: null,
    refundedAt: null,
    refundReasonCode: null,
    refundAmount: null,
  },
  status: 'PREPARING',
  promisedFulfillmentMinAt: '2026-07-31T12:30:00.000Z',
  promisedFulfillmentMaxAt: '2026-07-31T12:45:00.000Z',
  acceptedAt: '2026-07-31T12:02:00.000Z',
  preparingAt: '2026-07-31T12:05:00.000Z',
  readyAt: null,
  dispatchedAt: null,
  deliveredAt: null,
  cancelledAt: null,
  customerNotes: null,
  cancellation: { reasonCode: null, note: null, cancelledAt: null },
  recentHistory: [
    {
      id: 'history-1',
      fromStatus: 'PENDING',
      toStatus: 'CONFIRMED',
      actorName: 'Rafael Lima',
      source: 'DASHBOARD',
      reasonCode: null,
      note: null,
      isUndo: false,
      versionFrom: 2,
      versionTo: 3,
      createdAt: '2026-07-31T12:02:00.000Z',
    },
  ],
  recentPaymentHistory: [],
  version: 3,
  createdAt: '2026-07-31T12:00:00.000Z',
  statusChangedAt: '2026-07-31T12:05:00.000Z',
  lastChangedBy: 'Rafael Lima',
  operational: {
    stageLabel: 'Em preparo',
    stageStartedAt: '2026-07-31T12:05:00.000Z',
    elapsedMinutes: 58,
    alerts: [],
    durations: {
      acceptanceMinutes: 2,
      preparationMinutes: 58,
      readyMinutes: null,
      deliveryMinutes: null,
      totalMinutes: 63,
    },
  },
  operationalSla: {
    enabled: false,
    enabledAt: null,
    warningMinutes: 2,
    criticalMinutes: 4,
  },
  allowedActions: {
    accept: false,
    startPreparation: false,
    markReady: true,
    dispatch: false,
    complete: false,
    cancel: true,
    confirmPayment: true,
    markPaymentFailed: true,
    retryPayment: false,
    refundPayment: false,
    undo: false,
    viewCustomerContact: false,
    viewPaymentDetails: true,
    viewHistory: true,
    addInternalNote: true,
  },
} satisfies OrderDetailsDTO;

describe('OrderDetailModal', () => {
  beforeEach(() => {
    useOrderDetailsMock.mockReset();
    useOrderDetailsMock.mockReturnValue({
      data: undefined,
      error: null,
      isLoading: true,
      refetch: vi.fn(),
    });
    useOrderHistoryMock.mockReset();
    useOrderHistoryMock.mockReturnValue({
      data: undefined,
      error: null,
      hasNextPage: false,
      isFetching: false,
      fetchNextPage: vi.fn(),
      refetch: vi.fn(),
    });
  });

  it('não reserva um rail quando nenhum pedido está selecionado', () => {
    render(<OrderDetailModal {...baseProps} orderId={null} open={false} onOpenChange={vi.fn()} />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('Selecione um pedido')).not.toBeInTheDocument();
  });

  it('abre os detalhes como dialog drawer e permite fechar pelo cabeçalho', () => {
    const onOpenChange = vi.fn();
    render(<OrderDetailModal {...baseProps} orderId="order-1" open onOpenChange={onOpenChange} />);

    const drawer = screen.getByRole('dialog', { name: 'Carregando pedido' });
    expect(drawer).toHaveClass('order-details-drawer');

    fireEvent.click(screen.getByRole('button', { name: 'Fechar detalhes' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('monta endereço operacional com os campos estruturados quando o snapshot legado falta', () => {
    expect(
      formatDeliveryAddressForOperations({
        address: null,
        zoneName: 'Centro',
        street: 'Rua das Flores',
        number: '182',
        neighborhood: 'Centro',
        city: 'São Paulo',
        state: 'SP',
        postalCode: '01000-000',
      }),
    ).toBe('Rua das Flores, 182 · Centro · São Paulo - SP · 01000-000');
  });

  it('retira a versão do cabeçalho, mas a preserva no histórico', () => {
    useOrderDetailsMock.mockReturnValue({
      data: details,
      error: null,
      isLoading: false,
      refetch: vi.fn(),
    });

    render(<OrderDetailModal {...baseProps} orderId="order-1" open onOpenChange={vi.fn()} />);

    expect(screen.queryByText('Versão 3')).not.toBeInTheDocument();
    expect(screen.queryByText(/versão 3/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Andamento do pedido' }));
    expect(screen.getByText(/versão 3/)).toBeInTheDocument();
    expect(screen.getByText('Prometido ao cliente')).toBeInTheDocument();
  });

  it('prioriza produtos, telefone e endereço antes dos detalhes operacionais', () => {
    useOrderDetailsMock.mockReturnValue({
      data: {
        ...details,
        customer: { name: 'Mariana Souza', phone: '(11) 99999-9999' },
        modality: 'DELIVERY',
        delivery: {
          address: 'Rua das Flores, 182 · Centro · São Paulo - SP',
          zoneName: 'Centro',
          street: 'Rua das Flores',
          number: '182',
          neighborhood: 'Centro',
          city: 'São Paulo',
          state: 'SP',
          postalCode: '01000-000',
        },
        customerNotes: 'Sem cebola, por favor.',
        items: [
          {
            id: 'item-1',
            productName: 'X-Burguer Clássico',
            unitPrice: 3_290,
            quantity: 2,
            notes: 'Cortar ao meio',
            itemTotal: 6_580,
            offerGroup: null,
            options: [
              {
                id: 'option-1',
                name: 'Bacon extra',
                price: 300,
                groupName: 'Adicionais',
              },
            ],
          },
        ],
      } satisfies OrderDetailsDTO,
      error: null,
      isLoading: false,
      refetch: vi.fn(),
    });

    render(<OrderDetailModal {...baseProps} orderId="order-1" open onOpenChange={vi.fn()} />);

    const productsHeading = screen.getByRole('heading', { name: 'Itens' });
    const customerHeading = screen.getByRole('heading', { name: 'Cliente' });
    const paymentHeading = screen.getByRole('heading', { name: 'Pagamento' });
    const progress = screen.getByRole('button', { name: 'Andamento do pedido' });

    [productsHeading, paymentHeading, customerHeading, progress].reduce((before, after) => {
      expect(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      return after;
    });
    expect(screen.getByText('+ Bacon extra')).toBeInTheDocument();
    expect(screen.queryByText(/Adicionais/)).not.toBeInTheDocument();
    expect(screen.getByText('Obs: Cortar ao meio')).toBeInTheDocument();
    expect(screen.getByText('2× X-Burguer Clássico')).toBeInTheDocument();
    expect(screen.getByText('(11) 99999-9999')).toBeInTheDocument();
    expect(screen.getByText(/Rua das Flores, 182/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ligar para Mariana Souza' })).toHaveAttribute(
      'href',
      'tel:+5511999999999',
    );
    expect(screen.queryByRole('list', { name: 'Andamento do pedido' })).not.toBeInTheDocument();
    fireEvent.click(progress);
    expect(screen.getByRole('list', { name: 'Andamento do pedido' })).toBeInTheDocument();
  });

  it('separa subtotal, entrega, desconto e total e destaca o troco', () => {
    useOrderDetailsMock.mockReturnValue({
      data: {
        ...details,
        modality: 'DELIVERY',
        totals: { subtotal: 3_500, discount: 500, deliveryFee: 300, total: 3_300, adjustments: [] },
        payment: { ...details.payment, method: 'CASH', change: 700 },
      } satisfies OrderDetailsDTO,
      error: null,
      isLoading: false,
      refetch: vi.fn(),
    });
    render(<OrderDetailModal {...baseProps} orderId="order-1" open onOpenChange={vi.fn()} />);

    for (const [label, value] of [
      ['Subtotal', /^R\$\s35,00$/],
      ['Entrega', /^R\$\s3,00$/],
      ['Desconto', /R\$\s5,00$/],
      ['Total', /^R\$\s33,00$/],
    ] as const) {
      expect(screen.getByText(label, { selector: 'dt' }).nextElementSibling).toHaveTextContent(
        value,
      );
    }
    expect(screen.getByText(/Cliente paga com R\$\s40,00/)).toBeInTheDocument();
    expect(screen.getByText('Levar de troco').nextElementSibling).toHaveTextContent(/R\$\s7,00/);
  });
});

it('diz se a comanda saiu, quantas vezes e quando conferir', () => {
  const print = { copy: 'KITCHEN' as const, status: 'PRINTED' as const, printCount: 1, at: '' };
  expect(describePrint(print, '19:42')).toBe('Cozinha: impressa às 19:42');
  expect(describePrint({ ...print, printCount: 2 }, '20:10')).toBe(
    'Cozinha: 2 vezes, a última às 20:10',
  );
  expect(describePrint({ ...print, status: 'CLAIMED' }, '19:42')).toContain('confira se saiu');
});

it('junta etapas e pagamento sem repetir o que o histórico já conta', () => {
  const events = orderProgressEvents(
    {
      ...details,
      recentPaymentHistory: [
        {
          id: 'payment-1',
          action: 'PENDING_PAID',
          actorName: 'Rafael Lima',
          createdAt: '2026-07-31T12:03:00.000Z',
          note: null,
        },
      ],
    } as unknown as OrderDetailsDTO,
    details.recentHistory,
  );
  expect(events.map((event) => event.title)).toEqual([
    'Em preparo',
    'Pagamento confirmado',
    'Novo → Confirmado',
    'Novo',
  ]);
});
