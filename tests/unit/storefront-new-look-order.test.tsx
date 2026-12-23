import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  order: vi.fn(),
  connection: 'connected',
  navigate: vi.fn(),
  report: vi.fn(),
}));

vi.mock('@/server/repositories/order.repository', () => ({
  getOrderByPublicToken: mocks.order,
  isPublicOrderTokenExpired: vi.fn(),
}));
vi.mock('@/server/queries/public-store', () => ({
  getCanonicalPublicStoreSlug: vi.fn(),
  getPublicStoreShellBySlug: vi.fn().mockResolvedValue({
    id: 'store-a',
    slug: 'burger-do-ze',
    name: 'Burger do Zé',
    logoUrl: null,
    customization: { assets: { logo: null } },
  }),
}));
vi.mock('@/server/services/order-review.service', () => ({
  getOrderReviewByPublicToken: vi.fn().mockResolvedValue(null),
}));
vi.mock('@/server/services/consumer-auth.service', () => ({ canOfferOrderClaim: vi.fn() }));
vi.mock('@/lib/pusher/customer-channel', () => ({
  privateCustomerOrderChannel: vi.fn().mockResolvedValue('private-order-x'),
}));
vi.mock('@/lib/checkout/telemetry', () => ({ reportCheckoutConversionEvent: vi.fn() }));
vi.mock('@/features/orders/actions', () => ({ reportPixPaymentAction: mocks.report }));
vi.mock('@/lib/navigation/use-navigation-transition', () => ({
  useNavigationTransition: () => ({ navigate: mocks.navigate }),
}));
vi.mock('next/navigation', () => ({
  notFound: vi.fn(),
  redirect: vi.fn(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/hooks/use-customer-order-tracking', () => ({
  useCustomerOrderTracking: ({ initialState }: { initialState: unknown }) => ({
    state: initialState,
    expired: false,
    connection: mocks.connection,
    lastSynchronizedAt: null,
    error: null,
    isRefreshing: false,
    refresh: vi.fn(),
  }),
}));

import OrderPage from '@/app/[storeSlug]/order/[token]/page';
import { StorefrontLookProvider } from '@/components/storefront/storefront-look-context';

const minutes = (value: number) => new Date(Date.now() + value * 60_000);
const pixCode = '00020101021226890014br.gov.bcb.pix';

function makeOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-a',
    storeId: 'store-a',
    orderNumber: 74,
    publicToken: 'token-a',
    modality: 'DELIVERY',
    diningTableLabelSnapshot: null,
    deliveryAddress: 'Rua das Flores, 10, Centro',
    subtotal: 4790,
    deliveryFee: 500,
    discount: 0,
    priceAdjustments: [],
    total: 5290,
    paymentMethod: 'CASH',
    changeFor: null,
    status: 'PENDING',
    paymentStatus: 'PENDING',
    payment: { provider: null },
    mercadoPagoPayment: null,
    version: 1,
    statusChangedAt: minutes(-2),
    preparingAt: null,
    readyAt: null,
    dispatchedAt: null,
    promisedFulfillmentMinAt: minutes(25),
    promisedFulfillmentMaxAt: minutes(40),
    scheduledFor: null,
    updatedAt: minutes(-2),
    createdAt: minutes(-2),
    cancellationReasonCode: null,
    items: [
      {
        id: 'item-a',
        productName: 'X-Bacon',
        unitPrice: 2395,
        quantity: 2,
        notes: 'sem cebola',
        itemTotal: 4790,
        imageUrl: null,
        imageAssetId: null,
        options: [{ optionName: 'Ao ponto', optionPrice: 0 }],
      },
    ],
    store: {
      name: 'Burger do Zé',
      slug: 'burger-do-ze',
      timeZone: 'America/Sao_Paulo',
      whatsapp: '11999990000',
      address: {
        street: 'Rua da Loja',
        number: '1',
        complement: null,
        neighborhood: 'Centro',
        city: 'São Paulo',
        state: 'SP',
      },
      settings: {
        estimatedTimeMinMinutes: 25,
        estimatedTimeMaxMinutes: 40,
        pixKeyType: 'EMAIL',
        pixKey: 'pix@loja.test',
        pixRecipient: 'Burger do Zé',
        pixBank: 'Banco Teste',
        pixInstructions: null,
      },
      entitlement: { consumerIdentityEnabled: false },
    },
    ...overrides,
  };
}

function onlinePix(payment: Record<string, unknown> = {}, overrides: Record<string, unknown> = {}) {
  return makeOrder({
    status: 'AWAITING_PAYMENT',
    paymentMethod: 'PIX',
    payment: { provider: 'MERCADO_PAGO' },
    mercadoPagoPayment: {
      creationStatus: 'CREATED',
      qrCode: pixCode,
      ticketUrl: null,
      expiresAt: minutes(20),
      ...payment,
    },
    ...overrides,
  });
}

async function openPage(order: unknown, newLook = true) {
  vi.stubEnv('STOREFRONT_NEW_LOOK_SLUGS', newLook ? 'burger-do-ze' : '');
  mocks.order.mockResolvedValue(order);
  const page = await OrderPage({
    params: Promise.resolve({ storeSlug: 'burger-do-ze', token: 'token-a' }),
  });
  return render(<StorefrontLookProvider newLook={newLook}>{page}</StorefrontLookProvider>);
}

function before(first: Element, second: Element) {
  return Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.connection = 'connected';
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: async () => ({ paymentStatus: 'PENDING' }) }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('visual novo: acompanhar o pedido', () => {
  it('destaca a previsão e mostra as etapas da entrega em lista', async () => {
    await openPage(makeOrder({ status: 'PREPARING', preparingAt: minutes(-2) }));

    expect(screen.getByRole('heading', { name: 'Seu pedido está em preparo' })).toBeVisible();
    expect(screen.getByText('Previsão de chegada')).toBeVisible();
    expect(screen.getByText('Ao vivo · atualiza sozinho')).toBeVisible();
    const steps = within(screen.getByRole('list', { name: 'Etapas do pedido' })).getAllByRole(
      'listitem',
    );
    expect(steps).toHaveLength(6);
    expect(steps[4]).toHaveTextContent('Saiu para entrega');
    expect(steps[2]).toHaveAttribute('aria-current', 'step');
    expect(screen.getAllByRole('link', { name: /WhatsApp/ })).toHaveLength(1);
  });

  it('na retirada não fala em entrega e mostra onde buscar', async () => {
    await openPage(
      makeOrder({ modality: 'PICKUP', status: 'READY', deliveryFee: 0, deliveryAddress: null }),
    );

    expect(screen.getByRole('heading', { name: 'Pronto para retirar' })).toBeVisible();
    const steps = screen.getByRole('list', { name: 'Etapas do pedido' });
    expect(within(steps).getAllByRole('listitem')).toHaveLength(5);
    expect(steps).not.toHaveTextContent(/entreg/i);
    expect(steps).toHaveTextContent('Retirado');
    expect(screen.getByText(/Retirada · Rua da Loja, 1/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Abrir no mapa' })).toBeVisible();
    expect(screen.getByText('Dinheiro · pague na retirada')).toBeVisible();
  });

  it('avisa o atraso e deixa um só caminho para o WhatsApp', async () => {
    await openPage(
      makeOrder({
        status: 'PREPARING',
        createdAt: minutes(-120),
        statusChangedAt: minutes(-100),
        preparingAt: minutes(-100),
        promisedFulfillmentMinAt: minutes(-80),
        promisedFulfillmentMaxAt: minutes(-60),
      }),
    );

    expect(await screen.findByText(/Está levando mais que o previsto/)).toBeVisible();
    expect(screen.queryByText('Previsão de chegada')).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /WhatsApp/ })).toHaveLength(1);
  });

  it('avisa quando a loja demora a aceitar', async () => {
    await openPage(makeOrder({ createdAt: minutes(-15), statusChangedAt: minutes(-15) }));

    expect(await screen.findByText('A loja ainda não confirmou seu pedido.')).toBeVisible();
    expect(screen.getAllByRole('link', { name: /WhatsApp/ })).toHaveLength(1);
  });

  it('pedido cancelado diz o motivo, sem etapas nem previsão', async () => {
    await openPage(
      makeOrder({ status: 'CANCELLED', cancellationReasonCode: 'PRODUCT_UNAVAILABLE' }),
    );

    expect(screen.getByRole('heading', { name: 'Pedido cancelado' })).toBeVisible();
    expect(screen.getAllByText(/um item ficou indisponível/)[0]).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Etapas do pedido' })).not.toBeInTheDocument();
    expect(screen.queryByText('Previsão de chegada')).not.toBeInTheDocument();
    expect(screen.getByText('Dinheiro')).toBeVisible();
    expect(screen.queryByText(/pagamento pendente/i)).not.toBeInTheDocument();
  });

  it('pedido cancelado por Pix vencido oferece refazer', async () => {
    await openPage(
      onlinePix(
        {},
        { status: 'CANCELLED', paymentStatus: 'FAILED', cancellationReasonCode: 'PIX_EXPIRED' },
      ),
    );

    expect(screen.getByRole('button', { name: 'Refazer este pedido' })).toBeEnabled();
    expect(screen.getByText('Pix expirado')).toBeVisible();
    expect(screen.queryByText('Esperando o pagamento')).not.toBeInTheDocument();
  });

  it('pedido entregue pede a avaliação e oferece pedir de novo', async () => {
    await openPage(makeOrder({ status: 'DELIVERED', paymentStatus: 'PAID' }));

    expect(screen.getByRole('heading', { name: 'Pedido entregue' })).toBeVisible();
    expect(screen.getByRole('radiogroup', { name: 'Nota de 1 a 5 estrelas' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Pedir de novo' })).toBeEnabled();
    expect(screen.queryByRole('list', { name: 'Etapas do pedido' })).not.toBeInTheDocument();
  });

  it('sem conexão ao vivo oferece atualizar', async () => {
    mocks.connection = 'unavailable';
    await openPage(makeOrder());

    expect(screen.getByRole('button', { name: 'Atualizar' })).toBeEnabled();
    expect(screen.queryByText(/Ao vivo/)).not.toBeInTheDocument();
  });
});

describe('visual novo: pagar com Pix', () => {
  it('mostra o Pix online primeiro, sem repetir a situação do pedido', async () => {
    await openPage(onlinePix());

    const pix = screen.getByRole('region', { name: 'Pague com Pix' });
    expect(pix).toHaveTextContent(/R\$\s52,90/);
    expect(pix).toHaveTextContent('Esperando o pagamento');
    expect(within(pix).getByRole('img', { name: 'QR Code Pix' })).toBeVisible();
    expect(within(pix).getByRole('list', { name: 'Como pagar' }).children).toHaveLength(3);
    expect(within(pix).getByRole('button', { name: 'Já paguei' })).toBeEnabled();
    expect(before(pix, screen.getByRole('heading', { name: 'Detalhes' }))).toBe(true);
    expect(screen.queryByRole('heading', { name: 'Falta só o pagamento' })).not.toBeInTheDocument();
    expect(screen.queryByText(/outro jeito|teste/i)).not.toBeInTheDocument();
  });

  it('confirma a cópia e, se ela falhar, abre o código para copiar à mão', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await openPage(onlinePix());

    fireEvent.click(screen.getByRole('button', { name: 'Copiar código Pix' }));
    const copied = await screen.findByRole('button', { name: 'Código copiado' });
    expect(writeText).toHaveBeenCalledWith(pixCode);

    fireEvent.click(copied);
    expect(await screen.findByRole('alert')).toHaveTextContent('Selecione o código abaixo');
    expect(screen.getByRole('textbox', { name: 'Pix Copia e Cola' })).toBeVisible();
  });

  it('Pix vencido esconde o código e oferece refazer', async () => {
    await openPage(onlinePix({ expiresAt: minutes(-1) }));

    expect(screen.getByText('Este Pix venceu')).toBeVisible();
    expect(screen.queryByRole('img', { name: 'QR Code Pix' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Refazer este pedido' }));
    expect(mocks.navigate).toHaveBeenCalledWith('/burger-do-ze');
  });

  it('muda sozinho quando o pagamento entra', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ paymentStatus: 'PAID' }) }),
    );
    await openPage(onlinePix());

    expect(await screen.findByText('Pagamento confirmado!')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Copiar código Pix' })).not.toBeInTheDocument();
    expect(screen.queryByText(/pagamento pendente/i)).not.toBeInTheDocument();
  });

  it('no Pix da loja, mostra código, chave e recebedor', async () => {
    await openPage(makeOrder({ paymentMethod: 'PIX' }));

    const pix = screen.getByRole('region', { name: 'Pague com Pix' });
    expect(pix).toHaveTextContent('pix@loja.test');
    expect(pix).toHaveTextContent('Banco Teste');
    expect(within(pix).getByRole('button', { name: 'Copiar código Pix' })).toBeEnabled();
    expect(within(pix).getByRole('button', { name: 'Já paguei' })).toBeDisabled();
    expect(before(pix, screen.getByRole('heading', { name: 'A loja recebeu seu pedido' }))).toBe(
      true,
    );
    expect(mocks.report).not.toHaveBeenCalled();
  });

  it('depois do aceite, o andamento vem antes do Pix da loja', async () => {
    await openPage(makeOrder({ paymentMethod: 'PIX', status: 'PREPARING' }));

    expect(
      before(
        screen.getByRole('heading', { name: 'Seu pedido está em preparo' }),
        screen.getByRole('region', { name: 'Pague com Pix' }),
      ),
    ).toBe(true);
  });
});

it('com a chave desligada, a página continua no visual atual', async () => {
  await openPage(onlinePix({}, { status: 'AWAITING_PAYMENT' }), false);

  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'Itens do pedido' })).toBeVisible(),
  );
  expect(screen.getByRole('heading', { name: 'Aguardando pagamento' })).toBeVisible();
  expect(screen.queryByText('Esperando o pagamento')).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Detalhes' })).not.toBeInTheDocument();
});
