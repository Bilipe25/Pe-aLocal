import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { AnnouncementBanner } from '@/features/notifications/components/announcement-banner';

const mocks = vi.hoisted(() => ({ close: vi.fn(), value: null as unknown }));
vi.mock('@/features/notifications/client', () => ({ closeAnnouncementBanner: mocks.close }));
vi.mock('@/features/notifications/components/notifications-provider', () => ({
  useNotifications: () => mocks.value,
}));

const goTo = vi.fn();
const banner = {
  id: 'b1',
  type: 'MAINTENANCE',
  title: 'Manutenção hoje',
  message: 'Das 3h às 4h.',
  href: '/dashboard/orders' as string | null,
};
const show = (value: typeof banner | null) => {
  mocks.value = { storeId: 's1', refresh: vi.fn(), goTo, summary: { banner: value } };
  return render(<AnnouncementBanner />);
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.close.mockResolvedValue(null);
});

it('fechar esconde na hora e grava para a pessoa', () => {
  show(banner);
  fireEvent.click(screen.getByRole('button', { name: 'Fechar aviso: Manutenção hoje' }));
  expect(screen.queryByText('Manutenção hoje')).toBeNull();
  expect(mocks.close).toHaveBeenCalledWith('s1', 'b1');
  expect(goTo).not.toHaveBeenCalled();
});

it('tocar abre a tela escolhida', () => {
  show(banner);
  fireEvent.click(screen.getByRole('button', { name: /Das 3h às 4h/ }));
  expect(goTo).toHaveBeenCalledWith('/dashboard/orders');
});

it('sem destino só informa; sem faixa não ocupa espaço', () => {
  show({ ...banner, href: null }).unmount();
  expect(show(null).container).toBeEmptyDOMElement();
  show({ ...banner, href: null });
  expect(screen.getAllByRole('button')).toHaveLength(1);
});

it('com a central desligada não aparece', () => {
  mocks.value = null;
  expect(render(<AnnouncementBanner />).container).toBeEmptyDOMElement();
});
