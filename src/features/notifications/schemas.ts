import { z } from 'zod';

export const notificationQuerySchema = z.discriminatedUnion('view', [
  z.object({ view: z.literal('summary'), storeId: z.uuid() }),
  z.object({
    view: z.literal('list'),
    storeId: z.uuid(),
    filter: z.enum(['all', 'pending', 'news']).default('all'),
    cursor: z.string().max(120).optional(),
  }),
]);

export const notificationCommandSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('open'), storeId: z.uuid(), id: z.uuid() }),
  z.object({ action: z.literal('order-opened'), storeId: z.uuid(), orderId: z.uuid() }),
  z.object({ action: z.literal('close-banner'), storeId: z.uuid(), id: z.uuid() }),
  z.object({ action: z.literal('read-all'), storeId: z.uuid(), before: z.iso.datetime() }),
]);
