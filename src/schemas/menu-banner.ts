import { z } from 'zod';

const plain = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(
      (text) => !/[<>\p{Cc}]|(?:[a-z][a-z\d+.-]*:)?\/\/|www\.|\b[\w-]+\.[a-z]{2,}\b/iu.test(text),
      'Use texto simples, sem HTML ou links.',
    );

const target = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('PRODUCT'), productId: z.uuid(), badgeText: plain(24) }),
  z.strictObject({ kind: z.literal('OFFER'), offerId: z.uuid() }),
  z.strictObject({ kind: z.literal('COUPON'), couponId: z.uuid() }),
  z.strictObject({ kind: z.literal('NOTICE'), title: plain(60), subtitle: plain(120) }),
]);

const reference = z.strictObject({ id: z.uuid(), version: z.int().nonnegative() });
export const menuBannerCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('SAVE'),
    current: reference.optional(),
    target,
    endsAt: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
    isActive: z.boolean(),
    replace: reference.optional(),
  }),
  z.strictObject({
    action: z.literal('MOVE'),
    current: reference,
    neighbor: reference,
    direction: z.enum(['UP', 'DOWN']),
  }),
  z.strictObject({ action: z.literal('DISABLE'), current: reference }),
  z.strictObject({ action: z.literal('ARCHIVE'), current: reference }),
]);
export type MenuBannerCommand = z.input<typeof menuBannerCommand>;
