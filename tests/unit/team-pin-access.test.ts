// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isEasyPin, isPinRole, pinLinkMessage } from '@/domain/team/pin-access';
import { formatInviteDeadline } from '@/features/team/presentation';
import { acceptInviteSchema, createTeamInviteSchema } from '@/schemas/team';
import { hashPin, isPinAccessConfigured, verifyPin } from '@/server/services/team-pin.service';

describe('PIN da equipe', () => {
  beforeEach(() => vi.stubEnv('TEAM_PIN_SECRET', 'segredo-de-teste-com-mais-de-32-caracteres'));
  afterEach(() => vi.unstubAllEnvs());

  it('guarda um hash diferente a cada vez e confere só o PIN certo', async () => {
    const [first, second] = await Promise.all([hashPin('4821'), hashPin('4821')]);
    expect(first).not.toBe(second);
    expect(first).not.toContain('4821');
    await expect(verifyPin('4821', first)).resolves.toBe(true);
    await expect(verifyPin('4822', first)).resolves.toBe(false);
  });

  it('não confere sem a mesma chave do servidor', async () => {
    const stored = await hashPin('4821');
    vi.stubEnv('TEAM_PIN_SECRET', 'outra-chave-de-teste-com-mais-de-32-letras');
    await expect(verifyPin('4821', stored)).resolves.toBe(false);
    vi.stubEnv('TEAM_PIN_SECRET', '');
    expect(isPinAccessConfigured()).toBe(false);
    await expect(hashPin('4821')).rejects.toThrow('TEAM_PIN_SECRET');
  });

  it.each(['1111', '1234', '4321', '7890'])('recusa o PIN óbvio %s', (pin) => {
    expect(isEasyPin(pin)).toBe(true);
    expect(acceptInviteSchema.safeParse({ token: 'a'.repeat(43), pin }).success).toBe(false);
  });

  it('dono e gerente nunca entram com PIN nem recebem convite', () => {
    expect(isPinRole('OWNER')).toBe(false);
    expect(isPinRole('MANAGER')).toBe(false);
    const invite = { name: 'Lucas', phone: '(79) 99999-0000' };
    expect(createTeamInviteSchema.safeParse({ ...invite, role: 'OWNER' }).success).toBe(false);
    expect(createTeamInviteSchema.safeParse({ ...invite, role: 'ATTENDANT' }).success).toBe(true);
  });

  it('monta a mensagem e o prazo do convite', () => {
    const url = 'https://exemplo.com/convite#abc';
    expect(pinLinkMessage({ name: 'Lucas Rocha', teamName: 'Burger do Zé', url })).toContain(
      `Oi, Lucas! Este é o seu acesso à equipe de Burger do Zé.`,
    );
    const now = new Date('2026-12-23T18:00:00Z');
    const deadline = (iso: string) => formatInviteDeadline(new Date(iso), now, 'America/Sao_Paulo');
    expect(deadline('2026-12-24T17:59:00Z')).toBe('vence amanhã, 14:59');
    expect(deadline('2026-12-23T20:00:00Z')).toBe('vence hoje, 17:00');
    expect(deadline('2026-12-23T17:00:00Z')).toBe('link vencido');
  });
});
