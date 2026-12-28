import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LoyaltyPanel } from '@/features/loyalty/components/loyalty-panel';

const mocks = vi.hoisted(() => ({ save: vi.fn(), setActive: vi.fn() }));

vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react');
  const subscribe = (notify: () => void) => {
    const { pushState, replaceState } = window.history;
    window.history.pushState = (...args) => (pushState.apply(window.history, args), notify());
    window.history.replaceState = (...args) => (replaceState.apply(window.history, args), notify());
    window.addEventListener('popstate', notify);
    return () => {
      window.history.pushState = pushState;
      window.history.replaceState = replaceState;
      window.removeEventListener('popstate', notify);
    };
  };
  return {
    useSearchParams: () =>
      new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search)),
  };
});
vi.mock('@/features/loyalty/actions', () => ({
  saveLoyaltyProgramAction: mocks.save,
  setLoyaltyActiveAction: mocks.setActive,
}));

const program = {
  requiredOrders: 6,
  rewardType: 'FIXED_DISCOUNT' as const,
  rewardValue: 1_200,
  percentageBasisPoints: null,
  maximumDiscountValue: null,
  freeProductId: null,
  freeProductNameSnapshot: null,
  validityDays: 90,
  minimumOrderValue: 5_000,
  minimumEarningValue: 0,
  counterRedemptionEnabled: false,
  dineInEarningEnabled: false,
  isActive: true,
};
const BROWNIE = '4da03571-bffd-45ef-8c44-20686c487838';
const COOKIE = 'a665460d-b4be-48e6-8cb2-33ab2e5cc8a1';
const products = [
  { id: BROWNIE, name: 'Brownie', basePrice: 800, isSoldOut: false },
  { id: COOKIE, name: 'Cookie', basePrice: 600, isSoldOut: true },
];
const cookieProgram = {
  ...program,
  rewardType: 'FREE_PRODUCT' as const,
  rewardValue: null,
  freeProductId: COOKIE,
  freeProductNameSnapshot: 'Cookie',
};
const metrics = {
  participating: 13,
  earned: 6,
  used: 5,
  available: 1,
  expired: 0,
  ordersUsing: 5,
  benefitValueUsed: 5_000,
};

type Props = Partial<Parameters<typeof LoyaltyPanel>[0]>;
const panel = (props: Props = {}) => (
  <LoyaltyPanel
    program={program}
    canEdit
    advancedEnabled
    products={products}
    posEnabled
    tableOrdersEnabled
    averageOrderValue={3_180}
    metrics={metrics}
    {...props}
  />
);
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('tela da Fidelidade do lojista', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/dashboard/loyalty');
    vi.stubGlobal('scrollTo', vi.fn());
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal(
      'confirm',
      vi.fn(() => true),
    );
    mocks.save.mockResolvedValue({ success: true, data: undefined });
    mocks.setActive.mockResolvedValue({ success: true, data: undefined });
  });

  it('mostra resultados primeiro e a regra em uma frase', () => {
    render(panel());
    expect(screen.getByText('Ligada')).toBeVisible();
    const rule = screen.getByText('A cada 6 pedidos, o cliente ganha R$ 12,00 de desconto');
    const results = screen.getByRole('heading', { name: 'Resultados' });
    expect(results.compareDocumentPosition(rule)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByText('Usa em pedidos a partir de R$ 50,00, por 90 dias.')).toBeVisible();
    expect(screen.queryByText(/ciclo|crédito|versão|publicar|benefício/i)).toBeNull();
  });

  it('sem clientes, explica quando o pedido conta em vez de mostrar zeros', () => {
    render(panel({ metrics: { ...metrics, participating: 0 } }));
    expect(screen.getByText(/Ninguém começou a juntar ainda/)).toBeVisible();
    expect(screen.queryByText('Prêmios ganhos')).toBeNull();
  });

  it('gerente vê tudo, mas não muda nem pelo endereço da edição', () => {
    window.history.replaceState(null, '', '/dashboard/loyalty?editar=1');
    render(panel({ canEdit: false }));
    expect(screen.getByText('Só o dono da loja pode mudar a regra.')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('salva a mudança em centavos e mantém ligada', async () => {
    render(panel());
    click('Mudar regra');
    click('Mais um');
    type('Valor do desconto', '15,50');
    expect(screen.getByText('A cada 7 pedidos, você ganha R$ 15,50 de desconto.')).toBeVisible();
    click('Salvar');
    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith(
        expect.objectContaining({ requiredOrders: 7, rewardValue: 1_550, isActive: true }),
      ),
    );
    expect(await screen.findByText('Regra salva.')).toBeVisible();
    expect(
      screen.getByText('A cada 7 pedidos, o cliente ganha R$ 15,50 de desconto'),
    ).toBeVisible();
    expect(window.location.search).toBe('');
  });

  it('mudar a regra pausada não liga sozinha', async () => {
    render(panel({ program: { ...program, isActive: false } }));
    expect(screen.getByText('Pedidos novos não estão contando.')).toBeVisible();
    click('Mudar regra');
    click('Mais um');
    click('Salvar');
    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ isActive: false })),
    );
  });

  it('sem internet, avisa e guarda o que foi preenchido', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    mocks.save.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    render(panel());
    click('Mudar regra');
    type('Valor do desconto', '20,00');
    click('Salvar');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Sem internet. A regra não foi salva.',
    );
    expect(screen.getByLabelText('Valor do desconto')).toHaveValue('20,00');
    fireEvent.click(await screen.findByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Regra salva.')).toBeVisible();
    vi.restoreAllMocks();
  });

  it('mostra o erro no campo e não envia', () => {
    render(panel());
    click('Mudar regra');
    type('Valor do desconto', '');
    click('Salvar');
    expect(screen.getByLabelText('Valor do desconto')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Nada foi salvo ainda');
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('valor mínimo para contar começa vazio, recusa texto e vai em centavos', async () => {
    render(panel());
    click('Mudar regra');
    click(/Mais opções/);
    const field = screen.getByLabelText('Só contar pedidos a partir de');
    expect(field).toHaveValue('');
    type('Só contar pedidos a partir de', 'vinte');
    click('Salvar');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    type('Só contar pedidos a partir de', '20,00');
    fireEvent.click(screen.getByLabelText('60 dias'));
    click('Salvar');
    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith(
        expect.objectContaining({ minimumEarningValue: 2_000, validityDays: 60 }),
      ),
    );
  });

  it('respeita os limites de 2 e 20 pedidos', () => {
    render(panel({ program: { ...program, requiredOrders: 20 } }));
    click('Mudar regra');
    expect(screen.getByRole('button', { name: 'Mais um' })).toBeDisabled();
    for (let index = 0; index < 18; index += 1) click('Menos um');
    expect(screen.getByRole('button', { name: 'Menos um' })).toBeDisabled();
  });

  it('pergunta antes de sair sem salvar e descarta só se a pessoa confirmar', () => {
    const confirm = vi.mocked(window.confirm).mockReturnValueOnce(false);
    render(panel());
    click('Mudar regra');
    click('Voltar para a Fidelidade');
    expect(confirm).not.toHaveBeenCalled();

    vi.mocked(window.confirm).mockReset().mockReturnValueOnce(false).mockReturnValueOnce(true);
    click('Mudar regra');
    type('Valor do desconto', '20,00');
    click('Voltar para a Fidelidade');
    expect(screen.getByLabelText('Valor do desconto')).toHaveValue('20,00');
    click('Voltar para a Fidelidade');
    click('Mudar regra');
    expect(screen.getByLabelText('Valor do desconto')).toHaveValue('12,00');
  });

  it('o voltar do celular fecha a edição e guarda o rascunho', async () => {
    render(panel());
    click('Mudar regra');
    type('Valor do desconto', '20,00');
    act(() => window.history.back());
    expect(await screen.findByRole('heading', { name: 'Resultados' })).toBeVisible();
    click('Mudar regra');
    expect(screen.getByLabelText('Valor do desconto')).toHaveValue('20,00');
  });

  it('pausa só depois de confirmar', async () => {
    render(panel());
    click('Pausar');
    expect(screen.getByRole('dialog')).toHaveTextContent('Ninguém perde o que já juntou');
    expect(mocks.setActive).not.toHaveBeenCalled();
    click('Pausar');
    await waitFor(() => expect(mocks.setActive).toHaveBeenCalledWith(false));
    expect(await screen.findByText('Pausada')).toBeVisible();
    const turnOn = screen.getByRole('button', { name: 'Ligar' });
    await waitFor(() => expect(turnOn).toBeEnabled());
    fireEvent.click(turnOn);
    await waitFor(() => expect(mocks.setActive).toHaveBeenCalledWith(true));
  });

  it('avisa quando o produto do prêmio está esgotado e exige outro para salvar', () => {
    render(panel({ program: cookieProgram }));
    expect(screen.getByText('Produto esgotado: Cookie')).toBeVisible();
    click('Mudar regra');
    click('Salvar');
    expect(screen.getByText('Escolha um produto disponível para salvar.')).toBeVisible();
    expect(screen.getByRole('option', { name: 'Cookie · esgotado' })).toBeDisabled();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('explica ao lado da regra por que não ligou', async () => {
    mocks.setActive.mockResolvedValue({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Escolha um produto disponível desta loja.',
        details: [{ field: 'freeProductId', message: 'Escolha um produto disponível agora.' }],
      },
    });
    render(panel({ program: { ...cookieProgram, isActive: false } }));
    click('Ligar');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A fidelidade não foi ligada.Escolha um produto disponível agora.',
    );
    expect(screen.getByText('Pausada')).toBeVisible();
  });

  it('plano simples: só desconto em reais, sem validade', () => {
    render(
      panel({ advancedEnabled: false, products: [], program: { ...program, validityDays: null } }),
    );
    click('Mudar regra');
    expect(screen.queryByRole('radio')).toBeNull();
    expect(
      screen.getByText('Use em pedidos a partir de R$ 50,00. Sem prazo para usar.'),
    ).toBeVisible();
    expect(screen.getByLabelText('Só contar pedidos a partir de')).toBeVisible();
  });

  describe('prêmio no balcão', () => {
    const option = () => screen.getByRole('switch', { name: /Usar prêmio no balcão/ });

    it('começa desligado e só liga quando o dono salva', async () => {
      render(panel());
      click('Mudar regra');
      click(/Mais opções/);
      expect(option()).not.toBeChecked();
      fireEvent.click(option());
      click('Salvar');
      await waitFor(() =>
        expect(mocks.save).toHaveBeenCalledWith(
          expect.objectContaining({ counterRedemptionEnabled: true, isActive: true }),
        ),
      );
    });

    it('fica à vista no plano básico e some em loja sem PDV', () => {
      const { unmount } = render(panel({ advancedEnabled: false }));
      click('Mudar regra');
      expect(option()).toBeVisible();
      unmount();
      window.history.replaceState(null, '', '/dashboard/loyalty');
      render(panel({ advancedEnabled: false, posEnabled: false }));
      click('Mudar regra');
      expect(screen.queryByRole('switch', { name: /balcão/ })).toBeNull();
    });
  });

  describe('pedidos na mesa', () => {
    it('começa desligado, liga ao salvar e some em loja sem QR na mesa', async () => {
      const { unmount } = render(panel({ advancedEnabled: false }));
      click('Mudar regra');
      const option = screen.getByRole('switch', { name: /Contar pedidos na mesa/ });
      expect(option).not.toBeChecked();
      fireEvent.click(option);
      click('Salvar');
      await waitFor(() =>
        expect(mocks.save).toHaveBeenCalledWith(
          expect.objectContaining({ dineInEarningEnabled: true, counterRedemptionEnabled: false }),
        ),
      );
      unmount();
      window.history.replaceState(null, '', '/dashboard/loyalty');
      render(panel({ advancedEnabled: false, tableOrdersEnabled: false }));
      click('Mudar regra');
      expect(screen.queryByRole('switch', { name: /mesa/ })).toBeNull();
    });
  });

  describe('quanto custa', () => {
    const cost = () => screen.getByRole('region', { name: 'Quanto custa' });

    it('mostra o peso do prêmio nas vendas antes de ligar', () => {
      render(panel({ program: null }));
      expect(cost()).toHaveTextContent('Cerca de 6% das vendas a quem participa');
      expect(cost()).toHaveTextContent(
        'Um prêmio de R$ 10,00 a cada R$ 159,00 em pedidos. Conta feita com o pedido médio da loja, R$ 31,80.',
      );
      // 15% de um pedido de R$ 40,00, o mínimo para usar.
      fireEvent.click(screen.getByLabelText(/15% de desconto/));
      expect(cost()).toHaveTextContent('Cerca de 2% das vendas');
      expect(cost()).toHaveTextContent('Um prêmio de R$ 6,00 a cada R$ 254,40');
    });

    it('produto grátis entra pelo preço do cardápio, só depois de escolhido', () => {
      render(panel({ program: null }));
      fireEvent.click(screen.getByLabelText(/Um produto grátis/));
      expect(screen.queryByRole('region', { name: 'Quanto custa' })).toBeNull();
      type('Produto que ele ganha', BROWNIE);
      expect(cost()).toHaveTextContent('Um prêmio de R$ 8,00, pelo preço do cardápio, a cada');
    });

    it('com poucos pedidos, diz o valor sem porcentagem', () => {
      render(panel({ program: null, averageOrderValue: null }));
      expect(cost()).toHaveTextContent(/^Quanto custaUm prêmio de R\$\s10,00 a cada 5 pedidos$/);
      fireEvent.click(screen.getByLabelText(/15% de desconto/));
      expect(cost()).toHaveTextContent('Um prêmio de até R$ 20,00 a cada 8 pedidos');
    });

    it('acompanha a mudança da regra e o mínimo para contar', () => {
      render(panel());
      click('Mudar regra');
      expect(cost()).toHaveTextContent('Um prêmio de R$ 12,00 a cada R$ 190,80');
      type('Valor do desconto', '1,00');
      expect(cost()).toHaveTextContent('Menos de 1% das vendas');
      type('Valor do desconto', '15,00');
      click(/Mais opções/);
      type('Só contar pedidos a partir de', '50,00');
      expect(cost()).toHaveTextContent('Cerca de 5% das vendas');
      expect(cost()).toHaveTextContent(
        'Conta feita com pedidos de R$ 50,00, o mínimo para contar.',
      );
      type('Valor do desconto', '');
      expect(screen.queryByRole('region', { name: 'Quanto custa' })).toBeNull();
    });

    it('não aparece para o gerente', () => {
      render(panel({ program: null, canEdit: false, averageOrderValue: null }));
      expect(screen.queryByText('Quanto custa')).toBeNull();
    });
  });

  describe('primeira vez', () => {
    it('liga com um toque na opção pronta', async () => {
      render(panel({ program: null }));
      expect(screen.getByText('Desligada')).toBeVisible();
      click('Ligar fidelidade');
      await waitFor(() =>
        expect(mocks.save).toHaveBeenCalledWith(
          expect.objectContaining({
            requiredOrders: 5,
            rewardValue: 1_000,
            minimumOrderValue: 3_000,
            minimumEarningValue: 0,
            validityDays: 30,
            isActive: true,
          }),
        ),
      );
      expect(await screen.findByText('Fidelidade ligada.')).toBeVisible();
    });

    it('quem escolhe o produto grátis é o dono', async () => {
      render(panel({ program: null }));
      fireEvent.click(screen.getByLabelText(/Um produto grátis/));
      click('Ligar fidelidade');
      expect(screen.getByText('Escolha o produto que o cliente vai ganhar.')).toBeVisible();
      expect(mocks.save).not.toHaveBeenCalled();
      type('Produto que ele ganha', BROWNIE);
      expect(screen.getByText('A cada 5 pedidos, você ganha Brownie grátis.')).toBeVisible();
      click('Ligar fidelidade');
      await waitFor(() =>
        expect(mocks.save).toHaveBeenCalledWith(
          expect.objectContaining({ freeProductId: BROWNIE }),
        ),
      );
    });

    it('ajustar antes de ligar parte da opção escolhida', () => {
      render(panel({ program: null }));
      fireEvent.click(screen.getByLabelText(/15% de desconto/));
      click('Ajustar antes de ligar');
      expect(screen.getByLabelText('Porcentagem')).toHaveValue('15');
      expect(screen.getByLabelText('Desconto até')).toHaveValue('20,00');
      expect(screen.getByRole('button', { name: 'Ligar fidelidade' })).toBeVisible();
    });

    it('gerente só é avisado', () => {
      render(panel({ program: null, canEdit: false }));
      expect(screen.getByText('Só o dono da loja pode ligar a fidelidade.')).toBeVisible();
      expect(screen.queryByRole('button')).toBeNull();
    });
  });
});
