import { beforeEach, expect, it, vi } from 'vitest';

import { subscribeStoreChannel } from '@/lib/pusher/store-channel';

const client = vi.hoisted(() => ({ subscribe: vi.fn(() => ({})), unsubscribe: vi.fn() }));
vi.mock('@/lib/pusher/client', () => ({ getPusherClient: () => client }));

beforeEach(() => vi.clearAllMocks());

it('sair de uma tela não derruba o canal que o sininho ainda usa', () => {
  const bell = subscribeStoreChannel('loja-1');
  const screen = subscribeStoreChannel('loja-1');
  screen.release();
  screen.release();
  expect(client.unsubscribe).not.toHaveBeenCalled();
  bell.release();
  expect(client.unsubscribe).toHaveBeenCalledExactlyOnceWith('private-store-loja-1');
});
