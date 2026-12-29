import { fireEvent, render, screen, within, cleanup, waitFor } from '@testing-library/react';
import { it, expect, vi, afterEach, beforeEach } from 'vitest';
import { BannerPanel } from '@/features/banners/panel';
import type { PanelData, Row } from '@/features/banners/model';
import { updateMenuBanner } from '@/features/banners/actions';
import { storeAssetUploadMetadataSchema } from '@/schemas/store-asset';
vi.mock('@/features/banners/actions', () => ({
  updateMenuBanner: vi.fn(async () => ({ success: true })),
}));
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
const row = (id: string): Row => ({
  id,
  active: true,
  visible: true,
  version: 2,
  reserved: true,
  reason: null,
  endsAt: '2026-12-29T03:00:00.000Z',
  target: { kind: 'NOTICE', title: 'Banner ' + id, subtitle: 'Aviso da loja' },
});
const data: PanelData = {
  storeId: 'loja',
  canEdit: true,
  now: '2026-12-28T15:00:00.000Z',
  name: 'Loja',
  timeZone: 'America/Sao_Paulo',
  cover: null,
  color: '#b83f09',
  choices: [],
  rows: [],
  categories: [],
};
function create() {
  fireEvent.click(screen.getAllByText('Criar banner')[0]);
}
it('rejeita arte pelo caminho antigo e aceita a capa', () => {
  const valid = (assetType: string) =>
    storeAssetUploadMetadataSchema.safeParse({ assetType, altText: 'Imagem' }).success;
  expect(valid('BANNER')).toBe(false);
  expect(valid('COVER')).toBe(true);
  expect(valid('LOGO')).toBe(true);
});
it('oferece somente o cupom disponível e limita a data ao vencimento', async () => {
  const deadline = '2026-12-28T20:00:00.000Z';
  const choice = {
    id: 'coupon',
    available: true,
    deadline,
    card: {
      kind: 'COUPON' as const,
      id: 'coupon',
      code: 'LOJA10',
      minimum: 3000,
      title: '10% de desconto',
      label: 'Cupom',
    },
  };
  render(
    <BannerPanel
      data={{
        ...data,
        choices: [
          choice,
          { ...choice, id: 'paused', available: false, card: { ...choice.card, code: 'PAUSADO' } },
        ],
      }}
    />,
  );
  create();
  fireEvent.click(screen.getByRole('button', { name: /Cupom/ }));
  expect(screen.queryByText(/PAUSADO/)).toBeNull();
  expect(screen.getByLabelText('Horário da loja')).toHaveAttribute('max', '2026-12-28T17:00');
  fireEvent.click(screen.getByText('Colocar no ar'));
  await waitFor(() =>
    expect(updateMenuBanner).toHaveBeenCalledWith('loja', {
      action: 'SAVE',
      isActive: true,
      endsAt: deadline,
      target: { kind: 'COUPON', couponId: 'coupon' },
    }),
  );
});
it('sem ofertas e cupons oferece caminhos de criação', () => {
  render(<BannerPanel data={data} />);
  create();
  expect(screen.getByText('Criar oferta')).toHaveAttribute(
    'href',
    '/dashboard/offers/new/promotion',
  );
  fireEvent.click(screen.getByRole('button', { name: /Cupom/ }));
  expect(screen.getByText('Criar cupom')).toHaveAttribute('href', '/dashboard/coupons?novo=1');
  expect(screen.getByText('Ver cupons')).toHaveAttribute('href', '/dashboard/coupons');
});
it('prévia ao digitar e substituição explícita no fuso da loja', async () => {
  render(<BannerPanel data={{ ...data, rows: ['a', 'b', 'c'].map(row) }} />);
  create();
  fireEvent.click(screen.getByRole('button', { name: /Aviso/ }));
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Hoje abrimos' } });
  fireEvent.change(screen.getByLabelText('Frase'), { target: { value: 'A partir das 18h' } });
  expect(screen.getByText('Hoje abrimos')).toBeVisible();
  const save = screen.getByText('Colocar no ar');
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'b' } });
  fireEvent.click(save);
  await waitFor(() =>
    expect(updateMenuBanner).toHaveBeenCalledWith('loja', {
      action: 'SAVE',
      target: { kind: 'NOTICE', title: 'Hoje abrimos', subtitle: 'A partir das 18h' },
      endsAt: '2026-12-29T03:00:00.000Z',
      isActive: true,
      replace: { id: 'b', version: 2 },
    }),
  );
});
it('excluir exige confirmação', async () => {
  render(<BannerPanel data={{ ...data, rows: [row('a')] }} />);
  fireEvent.click(screen.getByLabelText('Excluir Banner a'));
  expect(updateMenuBanner).not.toHaveBeenCalled();
  fireEvent.click(within(await screen.findByRole('dialog')).getByText('Excluir'));
  await waitFor(() =>
    expect(updateMenuBanner).toHaveBeenCalledWith('loja', {
      action: 'ARCHIVE',
      current: { id: 'a', version: 2 },
    }),
  );
});
it('somente leitura não mostra comandos', () => {
  render(<BannerPanel data={{ ...data, canEdit: false, rows: [row('a')] }} />);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByRole('switch')).toBeNull();
});
