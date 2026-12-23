import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  clipboardWriteText: vi.fn(),
  reportPixPaymentAction: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('@/features/orders/actions', () => ({
  reportPixPaymentAction: mocks.reportPixPaymentAction,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));

import { PixPaymentInfo } from '@/components/storefront/pix-payment-info';
import {
  clearPaymentReportToken,
  readPaymentReportToken,
  storePaymentReportToken,
} from '@/lib/orders/payment-report-token-memory';

const props = {
  pixKeyType: 'E-mail',
  pixKey: 'financeiro@loja.test',
  pixRecipient: 'Loja Teste',
  pixBank: 'Banco',
  pixInstructions: null,
  total: 2500,
  orderNumber: 12,
  storeWhatsapp: null,
  storeName: 'Loja Teste',
  publicToken: '4da03571-bffd-45ef-8c44-20686c487838',
  paymentStatus: 'PENDING' as const,
};

describe('PixPaymentInfo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: mocks.clipboardWriteText },
    });
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn(() => false),
    });
    mocks.clipboardWriteText.mockResolvedValue(undefined);
    clearPaymentReportToken(props.publicToken);
    storePaymentReportToken(props.publicToken, 'report-token-a');
    mocks.reportPixPaymentAction.mockResolvedValue({
      success: true,
      data: {
        paymentStatus: 'CUSTOMER_REPORTED_PAID',
        version: 1,
        notificationPending: false,
      },
    });
  });

  afterEach(() => {
    clearPaymentReportToken(props.publicToken);
  });

  it('copia a chave com feedback acessível', async () => {
    render(<PixPaymentInfo {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copiar chave Pix' }));

    expect(await screen.findByText('Chave Pix copiada.')).toBeInTheDocument();
    expect(mocks.clipboardWriteText).toHaveBeenCalledWith('financeiro@loja.test');
  });

  it('copia o código Pix copia e cola com o valor e mostra o QR', async () => {
    render(
      <PixPaymentInfo
        {...props}
        pixPayload="00020126CODIGO6304ABCD"
        pixQrSvg='<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      />,
    );

    expect(
      screen.getAllByRole('img', { name: /QR Code Pix de R\$\s25,00/ }).length,
    ).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Copiar código Pix' }));

    expect(await screen.findByText(/Código Pix copiado/)).toBeInTheDocument();
    expect(mocks.clipboardWriteText).toHaveBeenCalledWith('00020126CODIGO6304ABCD');
    expect(screen.getByRole('button', { name: 'Código copiado' })).toBeInTheDocument();
  });

  it('com o código, não fala em chave e mantém o recado da loja', () => {
    render(
      <PixPaymentInfo
        {...props}
        pixPayload="00020126CODIGO6304ABCD"
        pixInstructions="Envie o comprovante."
      />,
    );
    expect(screen.queryByText(/chave/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /chave/i })).toBeNull();
    expect(screen.queryByText('financeiro@loja.test')).toBeNull();
    expect(screen.getByText('Envie o comprovante.')).toBeInTheDocument();
  });

  it('se não conseguir copiar, mostra o código para seleção manual', async () => {
    mocks.clipboardWriteText.mockRejectedValue(new Error('Permissão negada'));
    render(<PixPaymentInfo {...props} pixPayload="00020126CODIGO6304ABCD" />);
    expect(screen.queryByText('00020126CODIGO6304ABCD')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Copiar código Pix' }));
    expect(await screen.findByText('00020126CODIGO6304ABCD')).toBeInTheDocument();
    expect(screen.getByText(/Selecione o código abaixo/)).toBeInTheDocument();
  });

  it('sem código gerado, mostra só a chave', () => {
    render(<PixPaymentInfo {...props} />);
    expect(screen.queryByRole('button', { name: /código Pix/ })).not.toBeInTheDocument();
  });

  it('usa fallback por seleção quando a Clipboard API não está disponível', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execCommand,
    });
    render(<PixPaymentInfo {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copiar chave Pix' }));

    expect(await screen.findByText('Chave Pix copiada.')).toBeInTheDocument();
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(document.querySelector('textarea[aria-hidden="true"]')).toBeNull();
  });

  it('orienta seleção manual quando Clipboard e fallback falham', async () => {
    mocks.clipboardWriteText.mockRejectedValue(new Error('Permissão negada'));
    render(<PixPaymentInfo {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copiar chave Pix' }));

    expect(
      await screen.findByText(
        'Não foi possível copiar. Selecione a chave abaixo e copie pelo seu aparelho.',
      ),
    ).toBeInTheDocument();
    expect(document.querySelector('textarea[aria-hidden="true"]')).toBeNull();
  });

  it('informa pagamento e apresenta estado aguardando conferência', async () => {
    render(<PixPaymentInfo {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Já paguei' }));

    await waitFor(() => {
      expect(screen.getByText('Pagamento informado')).toBeInTheDocument();
    });
    expect(mocks.reportPixPaymentAction).toHaveBeenCalledWith({
      reportToken: 'report-token-a',
    });
    expect(readPaymentReportToken(props.publicToken)).toBeNull();
    expect(mocks.refresh).toHaveBeenCalledOnce();
  }, 10_000);

  it('descarta o token em memória quando o pagamento já está confirmado', async () => {
    render(<PixPaymentInfo {...props} paymentStatus="PAID" />);

    await waitFor(() => expect(readPaymentReportToken(props.publicToken)).toBeNull());
    expect(screen.getByText('Pagamento confirmado')).toBeInTheDocument();
  });

  it('mantém instruções e mostra erro seguro quando o relato falha', async () => {
    mocks.reportPixPaymentAction.mockResolvedValue({
      success: false,
      error: { code: 'RATE_LIMITED', message: 'Aguarde antes de tentar novamente.' },
    });
    render(<PixPaymentInfo {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Já paguei' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Aguarde antes de tentar novamente.',
    );
    expect(screen.getByText('financeiro@loja.test')).toBeInTheDocument();
  });

  it.each(['(85) 98888-7777', '+55 (85) 98888-7777', '5585988887777'])(
    'normaliza o WhatsApp %s sem duplicar o DDI do Brasil',
    (storeWhatsapp) => {
      render(<PixPaymentInfo {...props} storeWhatsapp={storeWhatsapp} />);

      expect(screen.getByRole('link', { name: 'Enviar comprovante no WhatsApp' })).toHaveAttribute(
        'href',
        expect.stringMatching(/^https:\/\/wa\.me\/5585988887777\?text=/),
      );
    },
  );

  it('não renderiza link de WhatsApp para número inválido', () => {
    render(<PixPaymentInfo {...props} storeWhatsapp="1234" />);

    expect(
      screen.queryByRole('link', { name: 'Enviar comprovante no WhatsApp' }),
    ).not.toBeInTheDocument();
  });
});
