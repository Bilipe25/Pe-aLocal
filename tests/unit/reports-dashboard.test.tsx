import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ReportsDashboard } from '@/features/reports/components/reports-dashboard';
import { parseReportsPeriod, reportsPeriodQuery } from '@/features/reports/period-url';
import type { AdvancedReportsDTO } from '@/types/reports';

const mocks = vi.hoisted(() => ({ getAdvancedReportsAction: vi.fn() }));

vi.mock('@/features/reports/actions', () => ({
  getAdvancedReportsAction: mocks.getAdvancedReportsAction,
}));

const noBase = {
  direction: 'NO_BASE',
  changePercent: null,
  label: 'Sem base anterior',
} as const;
const stableDuration = {
  direction: 'STABLE',
  changeSeconds: 0,
  changePercent: 0,
  label: 'Sem mudança relevante',
} as const;

function reportData(overrides: Partial<AdvancedReportsDTO> = {}): AdvancedReportsDTO {
  return {
    period: {
      preset: 'LAST_7_DAYS',
      label: '12–18 de ago de 2026',
      comparisonLabel: '05–11 de ago de 2026',
      startLocalDate: '2026-08-12',
      endLocalDate: '2026-08-18',
      todayLocalDate: '2026-08-18',
      timeZone: 'America/Fortaleza',
      granularity: 'DAY',
    },
    summary: {
      salesCents: 842050,
      orderCount: 186,
      averageTicketCents: 4896,
      cancelledOrders: 7,
      cancelledRatePercent: 3.8,
      pendingCents: 2880,
      refundedOrders: 1,
      refundedCents: 2890,
      previous: {
        salesCents: 751830,
        orderCount: 172,
        averageTicketCents: 4371,
        cancelledOrders: 9,
      },
      comparisons: {
        sales: {
          direction: 'UP',
          changePercent: 12,
          label: '12% acima do período anterior',
        },
        orderCount: {
          direction: 'UP',
          changePercent: 8,
          label: '8% acima do período anterior',
        },
        averageTicket: {
          direction: 'STABLE',
          changePercent: 0,
          label: 'Sem mudança relevante',
        },
        cancelledOrders: {
          direction: 'DOWN',
          changePercent: -2,
          label: '2% abaixo do período anterior',
        },
      },
    },
    series: [
      {
        key: '2026-08-12',
        label: 'qua',
        fullLabel: 'quarta-feira, 12 de agosto',
        orderCount: 22,
        salesCents: 98200,
      },
      {
        key: '2026-08-13',
        label: 'qui',
        fullLabel: 'quinta-feira, 13 de agosto',
        orderCount: 31,
        salesCents: 147500,
      },
      {
        key: '2026-08-14',
        label: 'sex',
        fullLabel: 'sexta-feira, 14 de agosto',
        orderCount: 42,
        salesCents: 191300,
      },
    ],
    products: {
      top: [
        { productId: 'product-a', name: 'X-Bacon da Casa', quantity: 74, salesCents: 221260 },
        { productId: 'product-b', name: 'Batata crocante', quantity: 58, salesCents: 92220 },
      ],
      stopped: [],
      addOns: [],
      combos: [],
      movements: [
        {
          productId: 'product-a',
          name: 'X-Bacon da Casa',
          currentQuantity: 74,
          previousQuantity: 50,
          direction: 'UP',
          changePercent: 48,
          label: '+48%',
        },
      ],
    },
    hours: {
      peak: {
        startHour: 19,
        endHour: 21,
        label: '19h–21h',
        orderCount: 42,
        sharePercent: 22.6,
      },
      quiet: {
        startHour: 15,
        endHour: 17,
        label: '15h–17h',
        orderCount: 8,
        sharePercent: 4.3,
      },
      strongestWeekday: null,
    },
    operation: {
      averageAcceptanceSeconds: 132,
      acceptanceSampleSize: 168,
      acceptanceComparison: stableDuration,
      averagePreparationSeconds: 1074,
      preparationSampleSize: 151,
      preparationComparison: {
        direction: 'SLOWER',
        changeSeconds: 174,
        changePercent: 19.3,
        label: '2 min 54 s mais lento',
      },
      bottleneck: {
        stage: 'PREPARATION',
        title: 'O principal aumento aconteceu no preparo.',
        description: 'Entre 19h–21h, a média chegou a 20 min.',
        currentAverageSeconds: 1074,
        previousAverageSeconds: 900,
        changeSeconds: 174,
        peakWindow: { label: '19h–21h', averageSeconds: 1200, sampleSize: 38 },
      },
      sla: { attentionOrders: 9, criticalOrders: 3, comparison: noBase },
    },
    modalities: [
      {
        modality: 'DELIVERY',
        label: 'Entrega',
        orderCount: 121,
        sharePercent: 65.1,
        salesCents: 570000,
        averageTicketCents: 5182,
        cancelledOrders: 5,
        cancelledRatePercent: 4.1,
      },
      {
        modality: 'PICKUP',
        label: 'Retirada e balcão',
        orderCount: 65,
        sharePercent: 34.9,
        salesCents: 272050,
        averageTicketCents: 4388,
        cancelledOrders: 2,
        cancelledRatePercent: 3.1,
      },
    ],
    channels: [
      {
        channel: 'DELIVERY',
        label: 'Entrega',
        orderCount: 121,
        salesCents: 570000,
        sharePercent: 67.7,
        averageTicketCents: 4711,
      },
      {
        channel: 'COUNTER',
        label: 'Balcão',
        orderCount: 65,
        salesCents: 272050,
        sharePercent: 32.3,
        averageTicketCents: 4185,
      },
    ],
    insights: [
      {
        id: 'PREPARATION_BOTTLENECK',
        category: 'OPERATION',
        priority: 100,
        tone: 'ATTENTION',
        title: 'Preparo pede atenção',
        description: 'Ficou 2 min 54 s mais lento.',
        evidence: {
          metric: 'AVERAGE_PREPARATION_SECONDS',
          current: 1074,
          previous: 900,
          changePercent: 19.3,
          unit: 'SECONDS',
        },
        sampleSize: 38,
      },
      {
        id: 'PRODUCT_GROWTH',
        category: 'PRODUCT',
        priority: 60,
        tone: 'POSITIVE',
        title: 'Produto em alta',
        description: 'X-Bacon da Casa vendeu 74 unidades.',
        evidence: {
          metric: 'PRODUCT_QUANTITY',
          current: 74,
          previous: 50,
          changePercent: 48,
          unit: 'UNITS',
        },
        sampleSize: 124,
      },
    ],
    intelligenceState: 'READY',
    ...overrides,
  };
}

describe('tela de Relatórios', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/dashboard/reports');
  });

  it('abre com vendas e o valor anterior, os mais vendidos e o que fazer, nesta ordem', () => {
    render(<ReportsDashboard initialData={reportData()} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Relatórios' })).toBeInTheDocument();
    // No celular a ordem na tela vem do `order` de cada cartão.
    const position = (card: HTMLElement) => Number(/\border-(\d+)/.exec(card.className)?.[1]);
    const cards = screen.getAllByRole('region').sort((a, b) => position(a) - position(b));
    expect(
      cards.map((card) => within(card).getByRole('heading', { level: 2 }).textContent),
    ).toEqual([
      'Quanto vendi',
      'Mais vendidos',
      'O que fazer',
      'Vendas por dia',
      'Produtos que mudaram',
      'Tempo e horários',
      'De onde vem a venda',
    ]);
    const sales = screen.getByRole('region', { name: 'Quanto vendi' });
    expect(sales).toHaveTextContent(/R\$\s8\.420,50.*12% a mais.*antes R\$\s7\.518,30/);
    expect(sales).toHaveTextContent(/Falta receber R\$\s28,80/);
    expect(sales).toHaveTextContent('“Antes” é 05–11 de ago de 2026.');
    expect(sales).toHaveTextContent(/1 pedido devolvido \(R\$\s28,90\) fora das vendas/);
    expect(screen.getByText('2min 12s')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hoje' })).toHaveClass('min-h-11');
  });

  it('mostra de onde vem a venda, com valor, pedidos e o mesmo total de Vendas', () => {
    render(<ReportsDashboard initialData={reportData()} />);
    const card = screen.getByRole('region', { name: 'De onde vem a venda' });
    expect(card).toHaveTextContent(
      /Balcão\s*65 pedidos · média R\$\s41,85\s*R\$\s2\.720,50\s*32,3%/,
    );
    expect(card).toHaveTextContent(/Total 186 pedidos\s*R\$\s8\.420,50$/);
  });

  it('mostra 5 produtos com o valor e abre os 10', () => {
    const data = reportData();
    data.products.top = Array.from({ length: 10 }, (_, index) => ({
      productId: `p-${index}`,
      name: `Produto ${index + 1}`,
      quantity: 20 - index,
      salesCents: 100_000 - index * 1000,
    }));
    render(<ReportsDashboard initialData={data} />);
    const top = within(screen.getByRole('region', { name: 'Mais vendidos' }));
    expect(top.getAllByRole('listitem')).toHaveLength(5);
    expect(top.getAllByRole('listitem')[0]).toHaveTextContent(
      /Produto 1\s*20 vendidos\s*R\$\s1\.000,00/,
    );

    const toggle = top.getByRole('button', { name: 'Ver os 10 mais vendidos' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(top.getAllByRole('listitem')).toHaveLength(10);
    fireEvent.click(top.getByRole('button', { name: 'Mostrar só 5' }));
    expect(top.getAllByRole('listitem')).toHaveLength(5);
  });

  it('mostra quem parou de vender uma vez só, com a situação no Catálogo', () => {
    const data = reportData();
    data.products.stopped = [
      { productId: 'product-c', name: 'Açaí', previousQuantity: 9, status: 'PAUSED' },
    ];
    data.products.movements.push({
      productId: 'product-c',
      name: 'Açaí',
      currentQuantity: 0,
      previousQuantity: 9,
      direction: 'DOWN',
      changePercent: -100,
      label: '−100%',
    });
    render(<ReportsDashboard initialData={data} />);
    expect(screen.getByRole('region', { name: 'Pararam de vender' })).toHaveTextContent(
      /Açaí\s*Está pausado no Catálogo\s*0 vendidos\s*antes 9/,
    );
    expect(screen.getByRole('region', { name: 'Produtos que mudaram' })).not.toHaveTextContent(
      'Açaí',
    );
  });

  it('mostra adicionais e combos só quando existem', () => {
    const { unmount } = render(<ReportsDashboard initialData={reportData()} />);
    expect(screen.queryByRole('region', { name: 'Adicionais e combos' })).not.toBeInTheDocument();
    unmount();

    const data = reportData();
    data.products.addOns = [{ name: 'Bacon extra', quantity: 1, salesCents: 500 }];
    render(<ReportsDashboard initialData={data} />);
    const extras = screen.getByRole('region', { name: 'Adicionais e combos' });
    expect(extras).toHaveTextContent(/Adicionais pagos\s*Bacon extra\s*1 vendido\s*R\$\s5,00/);
    expect(within(extras).queryByRole('heading', { name: 'Combos' })).not.toBeInTheDocument();
  });

  it('o gráfico escreve o valor e os pedidos de cada dia', () => {
    render(<ReportsDashboard initialData={reportData()} />);
    const days = within(screen.getByRole('region', { name: 'Vendas por dia' }));
    expect(days.getAllByRole('listitem').map((day) => day.textContent)).toEqual([
      expect.stringMatching(/^qua22 pedidosR\$\s982,00$/),
      expect.stringMatching(/^qui31 pedidosR\$\s1\.475,00$/),
      expect.stringMatching(/^sex42 pedidosR\$\s1\.913,00$/),
    ]);
  });

  it('põe o botão da IA ao lado do título, fora dos números', () => {
    render(<ReportsDashboard initialData={reportData()} assistant={<button>IA</button>} />);
    expect(screen.getByRole('button', { name: 'IA' }).parentElement).toContainElement(
      screen.getByRole('heading', { level: 1, name: 'Relatórios' }),
    );
  });

  it('a cor segue o sentido: menos cancelados é bom, mais cancelados é ruim', () => {
    const cancelled = () =>
      screen.getByText('Cancelados').parentElement!.querySelector('.font-semibold');
    const { unmount } = render(<ReportsDashboard initialData={reportData()} />);
    expect(cancelled()).toHaveClass('text-success');
    unmount();

    const { summary } = reportData();
    render(
      <ReportsDashboard
        initialData={reportData({
          summary: {
            ...summary,
            comparisons: {
              ...summary.comparisons,
              cancelledOrders: { direction: 'UP', changePercent: 40, label: '40% acima' },
            },
          },
        })}
      />,
    );
    expect(cancelled()).toHaveClass('text-error');
  });

  it('cada dica diz o que fazer; destaque sem ação não aparece', () => {
    const [bottleneck] = reportData().insights;
    render(
      <ReportsDashboard
        initialData={reportData({
          insights: [
            bottleneck!,
            { ...bottleneck!, id: 'COMMERCIAL_CHANGE', title: 'Movimento melhor' },
          ],
        })}
      />,
    );
    const tips = screen.getByRole('region', { name: 'O que fazer' });
    expect(tips).toHaveTextContent(/Preparo pede atenção.*Veja se falta gente na cozinha/);
    expect(tips).not.toHaveTextContent('Movimento melhor');
  });

  it('troca o período pela Server Action e guarda a escolha no endereço', async () => {
    const yesterday = reportData({
      period: { ...reportData().period, preset: 'YESTERDAY', label: 'Ontem, 17 de agosto' },
    });
    mocks.getAdvancedReportsAction.mockResolvedValue({ success: true, data: yesterday });
    render(<ReportsDashboard initialData={reportData()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Ontem' }));

    await waitFor(() => expect(screen.getByText('Ontem, 17 de agosto')).toBeInTheDocument());
    expect(mocks.getAdvancedReportsAction).toHaveBeenCalledWith({ preset: 'YESTERDAY' });
    expect(screen.getByRole('button', { name: 'Ontem' })).toHaveAttribute('aria-pressed', 'true');
    expect(window.location.search).toBe('?periodo=ontem');
  });

  it('ao voltar para a tela, mostra o período que está no endereço', async () => {
    window.history.replaceState(null, '', '/dashboard/reports?periodo=ontem');
    const yesterday = reportData({
      period: { ...reportData().period, preset: 'YESTERDAY', label: 'Ontem, 17 de agosto' },
    });
    mocks.getAdvancedReportsAction.mockResolvedValue({ success: true, data: yesterday });
    render(<ReportsDashboard initialData={reportData()} />);
    await waitFor(() => expect(screen.getByText('Ontem, 17 de agosto')).toBeInTheDocument());
    expect(mocks.getAdvancedReportsAction).toHaveBeenCalledExactlyOnceWith({ preset: 'YESTERDAY' });
  });

  it('escolher datas não passa de hoje e também vai para o endereço', async () => {
    mocks.getAdvancedReportsAction.mockResolvedValue({ success: true, data: reportData() });
    render(<ReportsDashboard initialData={reportData()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Escolher datas' }));
    expect(screen.getByLabelText('Até')).toHaveAttribute('max', '2026-08-18');
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-08-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ver período' }));
    await waitFor(() => expect(window.location.search).toBe('?de=2026-08-01&ate=2026-08-18'));
    expect(mocks.getAdvancedReportsAction).toHaveBeenCalledWith({
      preset: 'CUSTOM',
      startLocalDate: '2026-08-01',
      endLocalDate: '2026-08-18',
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Hoje' })).toBeEnabled());
  });

  it('sem vendas diz isso com palavras simples e ainda conta os cancelados', () => {
    render(
      <ReportsDashboard
        initialData={reportData({
          period: { ...reportData().period, preset: 'TODAY' },
          summary: { ...reportData().summary, orderCount: 0, salesCents: 0, cancelledOrders: 2 },
        })}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Ainda sem vendas hoje' })).toBeInTheDocument();
    expect(screen.getByText(/2 pedidos foram cancelados/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Mais vendidos' })).not.toBeInTheDocument();
  });

  it('sem internet avisa, mantém os números e o endereço, e tenta de novo', async () => {
    mocks.getAdvancedReportsAction.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    render(<ReportsDashboard initialData={reportData()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Este mês' }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Sem resposta do servidor. Confira a internet e tente de novo. Os dados anteriores continuam visíveis.',
      ),
    );
    expect(screen.getByRole('region', { name: 'Quanto vendi' })).toHaveTextContent(
      /R\$\s8\.420,50/,
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '7 dias' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
    expect(window.location.search).toBe('');

    mocks.getAdvancedReportsAction.mockResolvedValueOnce({ success: true, data: reportData() });
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(mocks.getAdvancedReportsAction).toHaveBeenLastCalledWith({ preset: 'THIS_MONTH' });
  });

  it('com poucos pedidos não dá dica, não compara e não aponta horário fraco', () => {
    render(
      <ReportsDashboard
        initialData={reportData({
          intelligenceState: 'INSUFFICIENT',
          summary: { ...reportData().summary, previous: null },
        })}
      />,
    );
    expect(screen.getByText(/As dicas aparecem quando houver pedidos/)).toBeInTheDocument();
    expect(screen.queryByText(/^antes R/)).not.toBeInTheDocument();
    expect(screen.getByText(/A comparação aparece quando/)).toBeInTheDocument();
    expect(screen.queryByText('Horário com menos pedidos')).not.toBeInTheDocument();
  });

  it('mantém duração anômala visível em horas legíveis', () => {
    render(
      <ReportsDashboard
        initialData={reportData({
          operation: { ...reportData().operation, averageAcceptanceSeconds: 40309 },
        })}
      />,
    );
    expect(screen.getByText('11h 11min 49s')).toBeInTheDocument();
  });
});

describe('período no endereço', () => {
  it('ida e volta dão o mesmo período', () => {
    for (const input of [
      { preset: 'TODAY' },
      { preset: 'YESTERDAY' },
      { preset: 'LAST_7_DAYS' },
      { preset: 'THIS_MONTH' },
      { preset: 'CUSTOM', startLocalDate: '2026-08-01', endLocalDate: '2026-08-18' },
    ] as const) {
      const params = Object.fromEntries(new URLSearchParams(reportsPeriodQuery(input)));
      expect(parseReportsPeriod(params)).toEqual(input);
    }
  });

  it('endereço vazio ou inválido abre em 7 dias', () => {
    for (const params of [
      {},
      { periodo: 'toString' },
      { periodo: ['hoje', 'ontem'] },
      { de: '2026-08-18', ate: '2026-08-01' },
      { de: '2026-02-31', ate: '2026-03-01' },
    ]) {
      expect(parseReportsPeriod(params)).toEqual({ preset: 'LAST_7_DAYS' });
    }
  });
});
