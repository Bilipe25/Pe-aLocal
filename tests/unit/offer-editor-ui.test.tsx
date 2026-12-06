import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));
vi.mock('@/features/offers/actions', () => ({
  createCanonicalOfferAction: mocks.create,
  updateCanonicalOfferAction: mocks.update,
}));
import { CanonicalOfferForm } from '@/features/offers/components/canonical-offer-form';
import { shiftOfferDate } from '@/domain/offers/editor';
import { isOfferEnded } from '@/domain/offers/status';
const offer = {
  id: 'offer',
  version: 3,
  kind: 'FREE_DELIVERY' as const,
  name: 'Frete especial',
  description: null,
  isActive: true,
  modalities: ['DELIVERY'],
  fixedPrice: 0,
  productId: null,
  minSubtotal: 3000,
  maxApplicationsPerOrder: 1,
  maxTotalUses: 20,
  maxUsesPerCustomer: 2,
  startsOn: '2026-09-10',
  endsOnExclusive: '2026-09-12',
  weekdays: [],
  startMinute: null,
  endMinuteExclusive: null,
};
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.clearAllMocks();
  mocks.create.mockResolvedValue({ success: true, data: { id: 'new' } });
  mocks.update.mockResolvedValue({ success: true });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe('revisão de oferta', () => {
  it('preenche todos os limites, mantém tipo imutável e usa data final inclusiva', () => {
    render(<CanonicalOfferForm products={[]} offer={offer} />);
    expect(screen.getByLabelText('Objetivo da oferta')).toBeDisabled();
    expect(screen.getByLabelText('Data final')).toHaveValue('2026-09-11');
    expect(screen.getByLabelText('Pedidos por pessoa')).toHaveValue(2);
    expect(screen.getByLabelText('Limite total de usos')).toHaveValue(20);
    expect(screen.getByLabelText('Pedido mínimo')).toHaveValue(30);
  });
  it('não salva antes da revisão e impede confirmação duplicada', async () => {
    render(<CanonicalOfferForm products={[]} offer={offer} />);
    fireEvent.click(screen.getByRole('button', { name: 'Revisar oferta' }));
    const confirm = await screen.findByRole('button', { name: 'Confirmar alterações' });
    expect(mocks.update).not.toHaveBeenCalled();
    let finish!: (value: unknown) => void;
    mocks.update.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.update).toHaveBeenCalledWith('offer', 3, expect.any(FormData));
    await act(async () => finish({ success: true }));
    expect(mocks.push).toHaveBeenCalledWith('/dashboard/offers');
  });
  it('uma alteração depois da revisão exige nova conferência e falha mantém os campos', async () => {
    render(<CanonicalOfferForm products={[]} offer={offer} />);
    fireEvent.click(screen.getByRole('button', { name: 'Revisar oferta' }));
    await screen.findByRole('button', { name: 'Confirmar alterações' });
    fireEvent.change(screen.getByLabelText('Nome para a equipe e para o cliente'), {
      target: { value: 'Nome revisado' },
    });
    expect(screen.queryByRole('button', { name: 'Confirmar alterações' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Revisar oferta' }));
    mocks.update.mockResolvedValue({
      success: false,
      error: { message: 'Outra pessoa alterou a oferta. Recarregue antes de salvar.' },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar alterações' }));
    await waitFor(() => expect(screen.getByText(/Outra pessoa alterou/)).toBeVisible());
    expect(screen.getByLabelText('Nome para a equipe e para o cliente')).toHaveValue(
      'Nome revisado',
    );
  });
});
describe('datas de ofertas', () => {
  it('converte a data final inclusiva nos limites de mês e ano', () => {
    expect(shiftOfferDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftOfferDate('2024-02-29', 1)).toBe('2024-03-01');
    expect(() => shiftOfferDate('2026-02-30', 1)).toThrow();
  });
  it('não encerra uma janela noturna antes do horário final local', () => {
    const schedule = { endsOnExclusive: '2026-09-12', startMinute: 1200, endMinuteExclusive: 120 };
    expect(isOfferEnded(schedule, 'America/Fortaleza', new Date('2026-09-12T04:00:00Z'))).toBe(
      false,
    );
    expect(isOfferEnded(schedule, 'America/Fortaleza', new Date('2026-09-12T05:00:00Z'))).toBe(
      true,
    );
  });
});
