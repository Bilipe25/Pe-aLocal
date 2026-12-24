import 'server-only';

import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

import type { Prisma } from '@prisma/client';
import { cookies } from 'next/headers';

import {
  isPinRole,
  MAX_PIN_ATTEMPTS,
  PIN_ROLES,
  PIN_SESSION_TTL_SECONDS,
} from '@/domain/team/pin-access';
import { PIN_DEVICE_COOKIE, PIN_SESSION_COOKIE } from '@/lib/team/pin-cookies';
import { createClient as createServerSupabaseClient } from '@/lib/supabase/server';
import { pinSchema } from '@/schemas/team';
import { getDb } from '@/server/database/client';
import { AuthenticationError, BusinessRuleError, ValidationError } from '@/server/errors';

// =============================================================================
// Entrada com PIN
// =============================================================================
//
// O PIN só vale junto com o segredo guardado no aparelho que abriu o convite.
// No banco ficam apenas hashes. As permissões são as mesmas de quem entra com
// e-mail: aqui só se descobre quem é a pessoa.

type Tx = Prisma.TransactionClient;

const DEVICE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
const NEW_LINK_HINT = 'Peça um novo link a quem cuida da loja.';

const SCRYPT = { cost: 16_384, blockSize: 8, parallelization: 1, keyLength: 32 };

export function newSecret() {
  return randomBytes(32).toString('base64url');
}

/** Os segredos têm 256 bits aleatórios: um hash simples já impede recuperá-los. */
export function hashSecret(secret: string) {
  return createHash('sha256').update(secret).digest('hex');
}

function pinPepper() {
  const secret = process.env.TEAM_PIN_SECRET ?? '';
  return secret.length >= 32 ? secret : null;
}

/** Sem a chave do servidor não dá para criar PIN, então o convite nem é oferecido. */
export function isPinAccessConfigured() {
  return pinPepper() !== null;
}

function derivePin(pin: string, salt: Buffer): Promise<Buffer> {
  const pepper = pinPepper();
  if (!pepper) throw new Error('TEAM_PIN_SECRET não configurado.');
  // Quatro números se adivinham rápido: sem a chave do servidor, o hash não serve para nada.
  const peppered = createHmac('sha256', pepper).update(pin).digest();
  const { cost, blockSize, parallelization, keyLength } = SCRYPT;
  return new Promise((resolve, reject) => {
    scrypt(
      peppered,
      salt,
      keyLength,
      { cost, blockSize, parallelization, maxmem: 64 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

export async function hashPin(pin: string) {
  const salt = randomBytes(16);
  const key = await derivePin(pin, salt);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPin(pin: string, stored: string) {
  const [scheme, salt, expected] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !expected) return false;
  const expectedKey = Buffer.from(expected, 'base64');
  const key = await derivePin(pin, Buffer.from(salt, 'base64'));
  return key.length === expectedKey.length && timingSafeEqual(key, expectedKey);
}

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  };
}

function newSession() {
  const secret = newSecret();
  return {
    secret,
    columns: {
      sessionHash: hashSecret(secret),
      sessionExpiresAt: new Date(Date.now() + PIN_SESSION_TTL_SECONDS * 1000),
    },
  };
}

/** Libera um aparelho para a pessoa, já com a sessão aberta. O aparelho anterior deixa de valer. */
export async function registerPinDevice(tx: Tx, memberId: string, pinHash: string) {
  const deviceSecret = newSecret();
  const session = newSession();
  const data = {
    deviceHash: hashSecret(deviceSecret),
    pinHash,
    failedAttempts: 0,
    ...session.columns,
  };
  await tx.teamPinDevice.upsert({
    where: { memberId },
    create: { memberId, ...data },
    update: { ...data, createdAt: new Date() },
  });
  return { deviceSecret, sessionSecret: session.secret };
}

/** O aparelho passa a ser desta pessoa: quem estava conectado nele por e-mail sai. */
export async function openPinSession(secrets: { deviceSecret?: string; sessionSecret: string }) {
  const store = await cookies();
  if (secrets.deviceSecret) {
    store.set(PIN_DEVICE_COOKIE, secrets.deviceSecret, cookieOptions(DEVICE_MAX_AGE_SECONDS));
  }
  store.set(PIN_SESSION_COOKIE, secrets.sessionSecret, cookieOptions(PIN_SESSION_TTL_SECONDS));
  const supabase = await createServerSupabaseClient();
  await supabase.auth.signOut({ scope: 'local' });
}

/** Encerra a sessão, mas mantém o aparelho: para voltar basta o PIN. */
export async function closePinSession() {
  const store = await cookies();
  const secret = store.get(PIN_SESSION_COOKIE)?.value;
  if (!secret) return;
  store.set(PIN_SESSION_COOKIE, '', cookieOptions(0));
  await getDb().teamPinDevice.updateMany({
    where: { sessionHash: hashSecret(secret) },
    data: { sessionHash: null, sessionExpiresAt: null },
  });
}

const usableMember = {
  isActive: true,
  removedAt: null,
  role: { in: [...PIN_ROLES] },
  user: { isActive: true },
  tenant: { status: 'ACTIVE' },
} satisfies Prisma.TenantMemberWhereInput;

/** Quem está com a sessão de PIN aberta neste aparelho, conferido no banco a cada requisição. */
export async function readPinSession() {
  const secret = (await cookies()).get(PIN_SESSION_COOKIE)?.value;
  if (!secret) return null;
  const device = await getDb().teamPinDevice.findFirst({
    where: {
      sessionHash: hashSecret(secret),
      sessionExpiresAt: { gt: new Date() },
      member: usableMember,
    },
    select: { member: { include: { user: { select: { id: true, name: true, email: true } } } } },
  });
  return device?.member ?? null;
}

const deviceSelect = {
  id: true,
  pinHash: true,
  failedAttempts: true,
  member: {
    select: {
      id: true,
      role: true,
      isActive: true,
      removedAt: true,
      tenantId: true,
      tenant: {
        select: { name: true, status: true, stores: { select: { name: true }, take: 2 } },
      },
      user: { select: { id: true, name: true, isActive: true } },
    },
  },
} satisfies Prisma.TeamPinDeviceSelect;

/** Com uma loja só, o nome dela é o que a pessoa reconhece. */
export function teamDisplayName(tenant: { name: string; stores: { name: string }[] }) {
  return tenant.stores.length === 1 ? tenant.stores[0]!.name : tenant.name;
}

async function findCurrentDevice() {
  const secret = (await cookies()).get(PIN_DEVICE_COOKIE)?.value;
  if (!secret) return null;
  return getDb().teamPinDevice.findUnique({
    where: { deviceHash: hashSecret(secret) },
    select: deviceSelect,
  });
}

function deviceProblem(device: NonNullable<Awaited<ReturnType<typeof findCurrentDevice>>>) {
  const { member } = device;
  if (!member.isActive || member.removedAt || !member.user.isActive || !isPinRole(member.role)) {
    return 'Seu acesso está pausado. Fale com quem cuida da loja.';
  }
  if (member.tenant.status !== 'ACTIVE') return 'O painel desta loja não está disponível agora.';
  if (device.failedAttempts >= MAX_PIN_ATTEMPTS) {
    return `PIN bloqueado depois de ${MAX_PIN_ATTEMPTS} erros. ${NEW_LINK_HINT}`;
  }
  return null;
}

/** O que a tela de PIN mostra neste aparelho. */
export async function getPinDeviceState() {
  const device = await findCurrentDevice();
  if (!device) return null;
  return {
    name: device.member.user.name,
    teamName: teamDisplayName(device.member.tenant),
    problem: deviceProblem(device),
  };
}

export async function hasPinDevice() {
  return Boolean((await cookies()).get(PIN_DEVICE_COOKIE)?.value);
}

/** Entra com o PIN no aparelho liberado. */
export async function signInWithPin(
  input: unknown,
  meta: { ipAddress?: string; userAgent?: string } = {},
) {
  const parsed = pinSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Digite os quatro números do PIN.');

  const device = await findCurrentDevice();
  if (!device) throw new AuthenticationError(`Este aparelho não está liberado. ${NEW_LINK_HINT}`);
  const problem = deviceProblem(device);
  if (problem) throw new BusinessRuleError(problem);

  const db = getDb();
  // A tentativa é contada antes de conferir: várias ao mesmo tempo não passam do limite.
  const counted = await db.teamPinDevice.updateManyAndReturn({
    where: { id: device.id, pinHash: device.pinHash, failedAttempts: { lt: MAX_PIN_ATTEMPTS } },
    data: { failedAttempts: { increment: 1 } },
    select: { failedAttempts: true },
  });
  const attempts = counted[0]?.failedAttempts;
  if (!attempts) {
    throw new BusinessRuleError(
      `PIN bloqueado depois de ${MAX_PIN_ATTEMPTS} erros. ${NEW_LINK_HINT}`,
    );
  }

  const { member } = device;
  const audit = {
    tenantId: member.tenantId,
    userId: member.user.id,
    entity: 'User',
    entityId: member.user.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  };

  if (!(await verifyPin(parsed.data.pin, device.pinHash))) {
    const remaining = MAX_PIN_ATTEMPTS - attempts;
    await db.auditLog.create({
      data: {
        ...audit,
        action: 'LOGIN_FAILED',
        metadata: { reason: remaining > 0 ? 'wrong_pin' : 'pin_locked' },
      },
    });
    throw new AuthenticationError(
      remaining > 0
        ? `PIN incorreto. ${remaining === 1 ? 'Resta 1 tentativa' : `Restam ${remaining} tentativas`}.`
        : `PIN bloqueado depois de ${MAX_PIN_ATTEMPTS} erros. ${NEW_LINK_HINT}`,
    );
  }

  const session = newSession();
  const opened = await db.teamPinDevice.updateMany({
    // Se um link novo trocou o PIN neste meio-tempo, este não vale mais.
    where: { id: device.id, pinHash: device.pinHash, member: usableMember },
    data: { failedAttempts: 0, ...session.columns },
  });
  if (opened.count === 0) {
    throw new AuthenticationError(`Este aparelho não está liberado. ${NEW_LINK_HINT}`);
  }
  await openPinSession({ sessionSecret: session.secret });
  await db.auditLog.create({ data: { ...audit, action: 'LOGIN', metadata: { method: 'PIN' } } });
  return { userId: member.user.id, tenantId: member.tenantId };
}
