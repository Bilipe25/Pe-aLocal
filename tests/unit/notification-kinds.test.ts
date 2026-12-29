import { describe, expect, it } from 'vitest';

import {
  ALL_NOTIFICATION_KINDS,
  listedNotificationKinds,
  needsActionFrom,
  visibleNotificationKinds,
} from '@/domain/notifications/kinds';
import { pushRule } from '@/domain/notifications/push';
import { defaultTenantAccess } from '@/server/permissions';

describe('quem vê cada aviso', () => {
  it('proprietário vê tudo', () => {
    expect(visibleNotificationKinds(defaultTenantAccess('OWNER'))).toEqual(ALL_NOTIFICATION_KINDS);
  });

  it('gerente vê tudo, menos o que hoje só o proprietário abre', () => {
    const visible = visibleNotificationKinds(defaultTenantAccess('MANAGER'));
    expect(ALL_NOTIFICATION_KINDS.filter((kind) => !visible.includes(kind))).toEqual([
      'PAYMENT_ACCOUNT',
      'INVOICE',
      'TRIAL_ENDING',
      'INVOICE_PAID',
      'INVITE_ACCEPTED',
    ]);
  });

  it('atendente vê pedidos, Pix, entregas e avaliações, nunca faturas', () => {
    expect(visibleNotificationKinds(defaultTenantAccess('ATTENDANT'))).toEqual([
      'NEW_ORDER',
      'ORDER_LATE',
      'PIX_TO_CONFIRM',
      'DELIVERY_ISSUE',
      'LATE_ORDERS',
      'STALE_ORDERS',
      'REVIEW_LOW',
      'REVIEW',
    ]);
  });

  it.each(['KITCHEN', 'COURIER', 'WAITER'] as const)('%s não tem sininho', (role) => {
    expect(visibleNotificationKinds(defaultTenantAccess(role))).toEqual([]);
  });

  it('atendente sem a área de pedidos não recebe avisos de pedido', () => {
    const visible = visibleNotificationKinds({
      tenantRole: 'ATTENDANT',
      permissionOverrides: { orders: false },
    });
    expect(visible).toEqual(['REVIEW_LOW', 'REVIEW']);
  });

  it('nota baixa é pendência só para quem pode responder', () => {
    expect(needsActionFrom('REVIEW_LOW', defaultTenantAccess('MANAGER'))).toBe(true);
    expect(needsActionFrom('REVIEW_LOW', defaultTenantAccess('ATTENDANT'))).toBe(false);
  });

  it('avisos agrupados não tocam no celular e tomam o lugar da avaliação avulsa na lista', () => {
    expect(pushRule('LATE_ORDERS')).toBeNull();
    expect(pushRule('STALE_ORDERS')).toBeNull();
    expect(pushRule('REVIEWS_PENDING')).toBeNull();
    expect(listedNotificationKinds(defaultTenantAccess('OWNER'))).not.toContain('REVIEW_LOW');
    expect(listedNotificationKinds(defaultTenantAccess('ATTENDANT'))).toContain('REVIEW_LOW');
  });
});
