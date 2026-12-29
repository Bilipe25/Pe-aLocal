import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CustomizationEditor } from '@/components/admin/customization-editor';
import { createDefaultCustomization } from '@/features/customization/domain';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/features/customization/actions', () => ({
  saveCustomizationDraftAction: vi.fn(),
  discardCustomizationDraftAction: vi.fn(),
  publishCustomizationAction: vi.fn(),
  restoreCustomizationRevisionAction: vi.fn(),
  restoreDefaultCustomizationAction: vi.fn(),
}));

function renderEditor(hasDraft = false, mode: 'merchant' | 'admin' = 'admin') {
  const config = createDefaultCustomization();
  return render(
    <CustomizationEditor
      mode={mode}
      tenantId="tenant-1"
      storeId="store-1"
      initialAssets={[]}
      initialDomains={[]}
      initialEntitlement={{
        maxAssetCount: 25,
        maxAssetStorageBytes: 50 * 1024 * 1024,
        maxBanners: 5,
        allowedLayoutTemplates: ['CLASSIC_LIST', 'MODERN_GRID', 'EDITORIAL_HERO'],
        allowedVisualPresets: [
          'CLASSIC',
          'MODERN',
          'MINIMALIST',
          'BURGER',
          'PIZZA',
          'ACAI_DESSERT',
          'EXECUTIVE_RESTAURANT',
          'DARK_PREMIUM',
        ],
        advancedTypographyEnabled: true,
        customDomainEnabled: false,
        platformBrandingRemovalEnabled: false,
        scheduledBannersEnabled: false,
        onlinePaymentsEnabled: false,
        operationalSlaEnabled: false,
        kdsEnabled: false,
        advancedReportsEnabled: false,
        orderPrintingEnabled: false,
        dineInQrEnabled: false,
        combosPromotionsEnabled: false,
      }}
      mercadoPagoReadiness={{
        rolloutEnabled: false,
        configurationReady: false,
        configuredBindings: 0,
        requiredBindings: 5,
        environment: 'sandbox',
      }}
      destinations={{ categories: [] }}
      storeSlug="loja-1"
      storeName="Loja de teste"
      storeStatus="OPEN"
      initialConfig={config}
      initialPublishedConfig={structuredClone(config)}
      initialDraftVersion={0}
      initialPublishedVersion={1}
      initialHasDraft={hasDraft}
      publishedAt="2026-07-17T12:00:00.000Z"
      revisions={[]}
    />,
  );
}

describe('CustomizationEditor', () => {
  it('expõe controles amigáveis sem editor manual de JSON', () => {
    renderEditor();

    expect(screen.getByRole('heading', { name: 'Textos da loja' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Logo e capa' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Busca e domínio' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Plano, recursos e histórico' }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/json/i)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Prévia responsiva' })).toBeInTheDocument();
    fireEvent.click(screen.getByText('Prévia do aplicativo'));
    expect(screen.getByRole('heading', { name: 'Aplicativo instalável' })).toBeInTheDocument();
    expect(screen.queryByText(/publicação independente/i)).toBeNull();
    expect(screen.getByText('Máximo de banners')).toBeInTheDocument();
    expect(screen.getByLabelText('Tipo de domínio')).toBeInTheDocument();
    expect(screen.getByLabelText('Endereço do domínio')).toBeInTheDocument();
  });

  it('mantém Logo e capa e remove todos os controles de banner', () => {
    renderEditor(false, 'merchant');
    expect(screen.getByText('Logo e capa')).toBeInTheDocument();
    expect(screen.queryByText(/banner/i)).toBeNull();
  });
  it('marca alterações locais e habilita o salvamento de draft', () => {
    renderEditor();
    const saveButton = screen.getByRole('button', { name: 'Salvar rascunho' });
    expect(saveButton).toBeDisabled();

    fireEvent.click(screen.getByText('Textos da loja'));
    fireEvent.change(screen.getByLabelText('Slogan'), { target: { value: 'Sabor local' } });

    expect(screen.getByText('Alterações não salvas')).toBeInTheDocument();
    expect(saveButton).toBeEnabled();
  });

  it('mantém a remoção da marca bloqueada sem entitlement', () => {
    renderEditor(true);

    expect(screen.getByLabelText('Exibir “Tecnologia por PedidoLocal”')).toBeDisabled();
  });

  it('explica quais alterações publicam com o rascunho e quais são imediatas', () => {
    renderEditor();

    expect(screen.getAllByText('Publica com o rascunho').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Aplica imediatamente').length).toBeGreaterThan(0);
  });

  it('intercepta navegação interna quando existem alterações não salvas', () => {
    renderEditor();
    fireEvent.click(screen.getByText('Textos da loja'));
    fireEvent.change(screen.getByLabelText('Slogan'), { target: { value: 'Sabor local' } });
    const link = document.createElement('a');
    link.href = '/admin/tenants';
    link.textContent = 'Sair';
    document.body.appendChild(link);

    fireEvent.click(link);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sair sem salvar?' })).toBeInTheDocument();
    link.remove();
  });
});
