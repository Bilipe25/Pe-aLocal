import 'server-only';

import { Prisma } from '@prisma/client';

import { STARTER_OPENING_HOURS, starterMenuFor } from '@/content/starter-menus';
import { STORE_PLAN_MONTHLY_PRICE_CENTS, trialEndsAtFrom } from '@/domain/billing/subscription';
import { createClient as createServerSupabaseClient } from '@/lib/supabase/server';
import { isReservedSlug } from '@/lib/reserved-slugs';
import { slugify } from '@/lib/utils';
import { validationDetails } from '@/schemas/admin-provisioning';
import {
  SIGNUP_METADATA_KEY,
  selfSignupProfileSchema,
  selfSignupSchema,
  type SignupAuthUser,
} from '@/schemas/self-signup';
import { getDb } from '@/server/database/client';
import { RateLimitError, ValidationError } from '@/server/errors';
import { getRateLimiter, RATE_LIMITS } from '@/server/rate-limit';
import { verifyTurnstileToken } from '@/server/security/turnstile';
import { createMembershipRecords, createStoreRecords } from '@/server/services/tenant.service';

// =============================================================================
// Cadastro pelo site (self-service)
// =============================================================================
//
// 1. `requestSelfSignup` cria a conta no Supabase Auth (que envia o e-mail de
//    confirmação) e guarda os dados do negócio nos metadados da conta.
// 2. Depois da confirmação, `completeSelfSignup` cria estabelecimento,
//    proprietário, loja e o teste grátis numa única transação. É idempotente:
//    roda no link do e-mail e, como reserva, no primeiro login.

export const SIGNUP_COMPLETE_PATH = '/auth/concluir-cadastro';

export async function requestSelfSignup(
  input: unknown,
  meta: { ipAddress: string | null; appUrl: string },
) {
  const parsed = selfSignupSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Revise os campos destacados.', validationDetails(parsed.error));
  }
  const data = parsed.data;

  const limit = await getRateLimiter().check({
    identifier: `signup:${meta.ipAddress ?? 'unknown'}`,
    ...RATE_LIMITS.selfSignup,
  });
  if (!limit.allowed) {
    throw new RateLimitError('Muitas tentativas de cadastro. Aguarde um minuto e tente de novo.');
  }

  const humanVerified = await verifyTurnstileToken({
    token: data.turnstileToken,
    remoteIp: meta.ipAddress,
    expectedAction: 'self-signup',
  });
  if (!humanVerified) {
    throw new ValidationError('Confirme que você não é um robô e tente de novo.');
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.auth.signUp({
    email: data.email,
    password: data.password,
    options: {
      emailRedirectTo: `${meta.appUrl}/auth/callback?next=${SIGNUP_COMPLETE_PATH}`,
      data: {
        name: data.name,
        [SIGNUP_METADATA_KEY]: {
          storeName: data.storeName,
          phone: data.phone,
          plan: data.plan,
          ...(data.segment ? { segment: data.segment } : {}),
        },
      },
    },
  });

  if (error) {
    const code = (error as { code?: string }).code;
    if (code === 'weak_password') {
      throw new ValidationError('Essa senha é fraca demais.', [
        { field: 'password', message: 'Use uma senha mais forte, com letras e números.' },
      ]);
    }
    if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') {
      throw new RateLimitError('Muitos cadastros agora. Aguarde alguns minutos e tente de novo.');
    }
    // E-mail já cadastrado e demais casos: resposta uniforme, sem revelar contas.
    if (code !== 'user_already_exists' && code !== 'email_exists') {
      console.error('[SELF_SIGNUP_FAILED]', { code: code ?? 'unknown' });
      throw new Error('Não foi possível criar a conta agora.');
    }
  }

  return { email: data.email };
}

export type CompleteSelfSignupResult =
  | { status: 'CREATED'; storeId: string }
  | { status: 'ALREADY_PROVISIONED' }
  | { status: 'EMAIL_NOT_CONFIRMED' }
  | { status: 'NO_SIGNUP_DATA' };

const MAX_SLUG_LENGTH = 50;

/** Endereço da loja a partir do nome, com sufixo quando já estiver em uso. */
async function pickAvailableSlug(storeName: string) {
  let base = slugify(storeName).slice(0, MAX_SLUG_LENGTH).replace(/-+$/, '');
  if (base.length < 3) base = `loja-${base || 'nova'}`.replace(/-+$/, '');
  const candidates = [base];
  for (let suffix = 2; suffix <= 9; suffix += 1) candidates.push(`${base}-${suffix}`);
  candidates.push(`${base}-${crypto.randomUUID().slice(0, 6)}`);

  const usable = candidates.filter((slug) => !isReservedSlug(slug));
  const db = getDb();
  const [stores, redirects] = await Promise.all([
    db.store.findMany({ where: { slug: { in: usable } }, select: { slug: true } }),
    db.storeSlugRedirect.findMany({
      where: { oldSlug: { in: usable } },
      select: { oldSlug: true },
    }),
  ]);
  const taken = new Set([...stores.map((s) => s.slug), ...redirects.map((r) => r.oldSlug)]);
  return usable.find((slug) => !taken.has(slug)) ?? `loja-${crypto.randomUUID().slice(0, 8)}`;
}

// A loja nasce com cardápio de exemplo, horário e pagamentos: mais gravações
// que o padrão de 5 s aguenta com o banco longe.
const STARTER_TRANSACTION_OPTIONS = { maxWait: 5_000, timeout: 20_000 } as const;

/**
 * Deixa a loja nova quase pronta para vender: horário sugerido (ter–dom,
 * 18h–23h), dinheiro e cartão na entrega (Pix só depois da chave, senão bloqueia
 * a abertura) e, se o lojista disse o tipo de negócio, um cardápio de exemplo
 * para ele trocar nomes e preços.
 */
export async function createStarterSetup(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; storeId: string; segment?: string | null },
) {
  const { tenantId, storeId } = input;
  await tx.storeSettings.update({
    where: { storeId },
    data: { acceptsPix: false, acceptsCash: true, acceptsCardOnDelivery: true },
  });
  await tx.openingHour.createMany({
    data: STARTER_OPENING_HOURS.map((hour) => ({ storeId, ...hour })),
  });

  const menu = starterMenuFor(input.segment);
  if (!menu.length) return;

  const categories: Prisma.CategoryCreateManyInput[] = [];
  const products: Prisma.ProductCreateManyInput[] = [];
  const groups: Prisma.ProductOptionGroupCreateManyInput[] = [];
  const options: Prisma.ProductOptionCreateManyInput[] = [];
  for (const [categoryIndex, category] of menu.entries()) {
    const categoryId = crypto.randomUUID();
    categories.push({
      id: categoryId,
      tenantId,
      storeId,
      name: category.name,
      sortOrder: categoryIndex + 1,
    });
    for (const [productIndex, product] of category.products.entries()) {
      const productId = crypto.randomUUID();
      products.push({
        id: productId,
        tenantId,
        storeId,
        categoryId,
        name: product.name,
        description: product.description,
        basePrice: product.price,
        isFeatured: product.featured ?? false,
        sortOrder: productIndex + 1,
      });
      for (const [groupIndex, group] of (product.optionGroups ?? []).entries()) {
        const groupId = crypto.randomUUID();
        groups.push({
          id: groupId,
          productId,
          title: group.title,
          isRequired: group.isRequired,
          isMultiple: group.isMultiple,
          minSelections: group.minSelections,
          maxSelections: group.maxSelections,
          pricingMode: group.pricingMode ?? 'SUM',
          sortOrder: groupIndex + 1,
        });
        for (const [optionIndex, option] of group.options.entries()) {
          options.push({
            groupId,
            name: option.name,
            price: option.price,
            sortOrder: optionIndex + 1,
          });
        }
      }
    }
  }
  await tx.category.createMany({ data: categories });
  await tx.product.createMany({ data: products });
  if (groups.length) await tx.productOptionGroup.createMany({ data: groups });
  if (options.length) await tx.productOption.createMany({ data: options });
}

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export async function completeSelfSignup(
  authUser: SignupAuthUser,
  now = new Date(),
): Promise<CompleteSelfSignupResult> {
  if (!authUser.email_confirmed_at || !authUser.email) return { status: 'EMAIL_NOT_CONFIRMED' };
  const email = authUser.email.toLowerCase();
  const db = getDb();

  const existing = await db.user.findFirst({
    where: { OR: [{ authUserId: authUser.id }, { email }] },
    select: { id: true },
  });
  if (existing) return { status: 'ALREADY_PROVISIONED' };

  const profile = selfSignupProfileSchema.safeParse(
    authUser.user_metadata?.[SIGNUP_METADATA_KEY] ?? null,
  );
  if (!profile.success) return { status: 'NO_SIGNUP_DATA' };
  const rawName = authUser.user_metadata?.name;
  const name =
    typeof rawName === 'string' && rawName.trim().length >= 2
      ? rawName.trim().slice(0, 100)
      : email.split('@')[0];
  const { storeName, phone, plan, segment } = profile.data;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const slug = await pickAvailableSlug(storeName);
    try {
      const storeId = await db.$transaction(async (tx) => {
        const tenant = await tx.tenant.create({
          data: { name: storeName, status: 'ACTIVE' },
          select: { id: true },
        });
        const owner = await tx.user.create({
          data: {
            authUserId: authUser.id,
            email,
            name,
            platformRole: 'USER',
            emailVerified: true,
          },
          select: { id: true },
        });
        await tx.auditLog.create({
          data: {
            tenantId: tenant.id,
            userId: owner.id,
            action: 'CREATE',
            entity: 'Tenant',
            entityId: tenant.id,
            metadata: { name: storeName, origin: 'SELF_SIGNUP', plan },
          },
        });
        await createMembershipRecords(tx, {
          tenantId: tenant.id,
          userId: owner.id,
          role: 'OWNER',
          actorUserId: owner.id,
          createdAccount: true,
          origin: 'SELF_SIGNUP',
        });
        const store = await createStoreRecords(tx, {
          tenantId: tenant.id,
          name: storeName,
          slug,
          plan,
          actorUserId: owner.id,
          origin: 'SELF_SIGNUP',
        });
        await tx.store.update({
          where: { id: store.id },
          data: { whatsapp: phone, phone },
        });
        await createStarterSetup(tx, { tenantId: tenant.id, storeId: store.id, segment });
        await tx.storeSubscription.create({
          data: {
            tenantId: tenant.id,
            storeId: store.id,
            planKey: plan,
            monthlyPriceCents: STORE_PLAN_MONTHLY_PRICE_CENTS[plan],
            trialEndsAt: trialEndsAtFrom(now),
          },
        });
        return store.id;
      }, STARTER_TRANSACTION_OPTIONS);
      return { status: 'CREATED', storeId };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const target = String((error as Prisma.PrismaClientKnownRequestError).meta?.target ?? '');
      // Outra aba concluiu o mesmo cadastro ao mesmo tempo.
      if (target.includes('authUserId') || target.includes('email')) {
        return { status: 'ALREADY_PROVISIONED' };
      }
      // Endereço ocupado entre a escolha e a gravação: tenta outro uma vez.
      if (!target.includes('slug') || attempt === 1) throw error;
    }
  }
  throw new Error('Não foi possível concluir o cadastro.');
}
