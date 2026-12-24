import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignupForm } from '@/components/marketing/signup-form';
import { marketingPlans } from '@/content/marketing';
import { StoreWelcome } from '@/features/stores/components/store-welcome';
import { buildSetupSteps } from '@/features/stores/setup-steps';
import { OrderSimulation } from '@/components/shared/order-simulation';

vi.mock('@/lib/turnstile-client', () => ({ getTurnstileToken: async () => null }));
afterEach(() => vi.unstubAllGlobals());

describe('primeiros passos do lojista', () => {
  it('mantém o plano e os campos ao voltar e envia somente na etapa de acesso', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    const send = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal('fetch', send);
    render(
      <SignupForm
        plans={marketingPlans({ ESSENTIAL: 3490, PROFESSIONAL: 5000, COMPLETE: 7990 })}
        trialDays={15}
        defaultPlan="essencial"
      />,
    );
    expect(screen.getByText('15 dias grátis, sem cartão')).toBeVisible();
    expect(screen.getByRole('option', { name: 'Essencial: R$ 34,90/mês' })).toBeVisible();
    const type = (name: string, value: string) =>
      fireEvent.change(screen.getByLabelText(name), { target: { value } });
    const click = (text: RegExp) => fireEvent.click(screen.getByRole('button', { name: text }));
    click(/Continuar/);
    expect(screen.getByLabelText('Nome da loja')).toBeInvalid();
    type('Nome da loja', 'Padaria da Ana');
    type('WhatsApp da loja', '85988881111');
    type('Plano e preço após o teste', 'completo');
    type('Qual é o seu tipo de negócio?', 'lanchonete-e-padaria');
    click(/Continuar/);
    expect(screen.getByText('Completo · R$ 79,90/mês após o teste')).toBeVisible();
    type('Seu nome', 'Ana Alves');
    click(/Voltar/);
    expect(screen.getByLabelText('Nome da loja')).toHaveValue('Padaria da Ana');
    expect(send).not.toHaveBeenCalled();
    click(/Continuar/);
    expect(screen.getByLabelText('Seu nome')).toHaveValue('Ana Alves');
    type('E-mail', 'ana@example.com');
    type('Crie uma senha', 'senha-de-teste');
    click(/Criar conta grátis/);
    expect(await screen.findByRole('heading', { name: 'Confirme seu e-mail' })).toBeVisible();
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(send.mock.calls[0][1].body)).toMatchObject({
      storeName: 'Padaria da Ana',
      plan: 'COMPLETE',
      segment: 'lanchonete-e-padaria',
    });
  });

  it('prioriza o primeiro item disponível e identifica etapas condicionais', () => {
    const setup = buildSetupSteps({
      storeId: 'a',
      issueCodes: ['PIX_CONFIGURATION_INVALID', 'DELIVERY_ZONE_REQUIRED', 'CATALOG_REQUIRED'],
      blockerCodes: ['PIX_CONFIGURATION_INVALID', 'CATALOG_REQUIRED'],
      isReady: false,
      storeOpen: false,
    });
    expect(setup.steps.find((step) => step.key === 'payments')?.optional).toBeFalsy();
    expect(setup.steps.find((step) => step.key === 'delivery')?.optional).toBeTruthy();
    const props = {
      storeId: 'a',
      name: 'Pães',
      firstVisit: true,
      firstName: 'Ana',
      setup,
      products: 0,
    };
    const { rerender } = render(<StoreWelcome {...props} categories={0} />);
    expect(screen.getByRole('link', { name: 'Criar primeira categoria' })).toHaveAttribute(
      'href',
      '/dashboard/catalog/categories/new',
    );
    rerender(<StoreWelcome {...props} categories={1} />);
    expect(screen.getByRole('link', { name: 'Cadastrar primeiro produto' })).toHaveAttribute(
      'href',
      '/dashboard/catalog/products/new',
    );
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '4');
  });

  it('não envia pedidos ao simular um produto da própria loja', () => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    const send = vi.fn();
    vi.stubGlobal('fetch', send);
    render(<OrderSimulation shop="Bistrô" dish={{ name: 'Café', cents: 375 }} />);
    for (const name of [
      /Aumentar quantidade/,
      /Simular pedido/,
      /Iniciar preparo/,
      /Marcar como pronto/,
    ])
      fireEvent.click(screen.getByRole('button', { name }));
    expect(screen.getByText('Pronto para retirada')).toBeVisible();
    expect(screen.getAllByText(/7,50/)).toHaveLength(2);
    expect(send).not.toHaveBeenCalled();
  });
});
