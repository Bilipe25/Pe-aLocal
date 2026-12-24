import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TeamDirectory } from '@/features/team/components/team-directory';
import {
  cancelTeamInviteAction,
  createMemberPinLinkAction,
  createTeamInviteAction,
  removeTeamMemberAction,
  resendTeamInviteAction,
  updateTeamMemberAction,
} from '@/features/team/actions';
import { formatRecentMoment } from '@/features/team/presentation';
import type { Team, TeamMember } from '@/server/services/team.service';

const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => nav }));
vi.mock('sonner', () => ({ toast: toasts }));
vi.mock('@/hooks/use-media-query', () => ({ useMediaQuery: () => true }));
vi.mock('@/features/team/actions', () => ({
  cancelTeamInviteAction: vi.fn(),
  createMemberPinLinkAction: vi.fn(),
  createTeamInviteAction: vi.fn(),
  resendTeamInviteAction: vi.fn(),
  removeTeamMemberAction: vi.fn(),
  updateTeamMemberAction: vi.fn(),
}));

const now = new Date('2026-12-23T18:30:00Z');
const timeZone = 'America/Sao_Paulo';
const attendantDefaults = {
  orders: true,
  pos: true,
  cancelOrders: false,
  catalog: false,
  reports: false,
};
const everything = { orders: true, pos: true, cancelOrders: true, catalog: true, reports: true };

function member(overrides: Partial<TeamMember>): TeamMember {
  return {
    id: 'ana',
    name: 'Ana Souza',
    email: 'ana@exemplo.com',
    phone: null,
    role: 'ATTENDANT',
    status: 'ACTIVE',
    permissions: attendantDefaults,
    lastAccessAt: new Date('2026-12-23T18:12:00Z'),
    createdAt: new Date('2026-01-01T00:00:00Z'),
    pin: 'NONE',
    canCreatePin: false,
    isSelf: false,
    canManage: true,
    ...overrides,
  };
}

const ownerTeam: Team = {
  name: 'Burger do Zé',
  invitableRoles: [],
  invites: [],
  kitchenIncluded: true,
  tablesIncluded: true,
  assignableRoles: ['ATTENDANT'],
  roleDefaults: { ATTENDANT: attendantDefaults },
  members: [
    member({
      id: 'ze',
      name: 'Zé Lima',
      role: 'OWNER',
      permissions: everything,
      isSelf: true,
      canManage: false,
    }),
    member({}),
    member({ id: 'bia', name: 'Bía Reis', role: 'MANAGER', permissions: everything }),
    member({ id: 'caio', name: 'Caio Melo', status: 'PAUSED', lastAccessAt: null }),
  ],
};

function renderTeam(team: Team = ownerTeam) {
  return render(<TeamDirectory tenantId="tenant-1" team={team} now={now} timeZone={timeZone} />);
}
const row = (name: RegExp) => screen.getByRole('button', { name });
const names = () => within(screen.getByRole('list')).getAllByRole('button').length;

async function open(name: RegExp) {
  fireEvent.click(row(name));
  const panel = await screen.findByRole('dialog');
  await waitFor(() => expect(within(panel).queryByText('Carregando…')).toBeNull());
  return within(panel);
}

describe('lista da equipe', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json([
          { id: 'a-1', text: 'Aceitou o pedido #104', createdAt: '2026-12-23T18:10:00Z' },
        ]),
      ),
    );
    vi.mocked(updateTeamMemberAction).mockResolvedValue({ success: true, data: undefined });
    vi.mocked(removeTeamMemberAction).mockResolvedValue({ success: true, data: undefined });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('busca por nome sem depender de acento e filtra por papel e pausados', () => {
    renderTeam();
    expect(names()).toBe(4);

    fireEvent.change(screen.getByLabelText('Buscar por nome'), { target: { value: 'BIA' } });
    expect(names()).toBe(1);
    expect(row(/Bía Reis/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Buscar por nome'), { target: { value: 'xyz' } });
    expect(screen.getByText('Ninguém encontrado.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Buscar por nome'), { target: { value: '' } });

    fireEvent.click(screen.getByRole('button', { name: 'Atendente' }));
    expect(names()).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: 'Pausados' }));
    expect(names()).toBe(1);
    expect(row(/Caio Melo/)).toBeInTheDocument();
  });

  it('não oferece papéis que ainda não podem ser usados', async () => {
    renderTeam();
    expect(screen.queryByText('Cozinha')).toBeNull();
    const panel = await open(/Ana Souza/);
    expect(panel.queryByRole('radio')).toBeNull();
    expect(panel.getByText('Atendente')).toBeInTheDocument();
    expect(panel.getByText('Aceitou o pedido #104')).toBeInTheDocument();
  });

  it('avisa quando a atividade não carrega, sem travar o resto', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 403 }));
    renderTeam();
    const panel = await open(/Ana Souza/);
    expect(await panel.findByText('Não foi possível carregar a atividade.')).toBeInTheDocument();
    expect(panel.getByRole('button', { name: 'Pausar' })).toBeEnabled();
  });

  it('mostra Salvar só depois de mudar e envia as permissões', async () => {
    renderTeam();
    const panel = await open(/Ana Souza/);
    expect(panel.queryByRole('button', { name: 'Salvar' })).toBeNull();

    fireEvent.click(panel.getByRole('switch', { name: 'Cancelar pedidos' }));
    fireEvent.click(panel.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
    expect(updateTeamMemberAction).toHaveBeenCalledWith('tenant-1', 'ana', {
      permissions: { ...attendantDefaults, cancelOrders: true },
    });
  });

  it('desliga e trava o cancelamento quando a pessoa deixa de ver pedidos', async () => {
    renderTeam();
    const panel = await open(/Bía Reis/);
    fireEvent.click(panel.getByRole('switch', { name: 'Ver e mudar pedidos' }));
    const cancel = panel.getByRole('switch', { name: /Cancelar pedidos/ });
    expect(cancel).not.toBeChecked();
    expect(cancel).toBeDisabled();
  });

  it('avisa que o dono não consegue desfazer a troca de um gerente', async () => {
    renderTeam();
    const panel = await open(/Bía Reis/);
    fireEvent.click(panel.getByRole('radio', { name: 'Atendente' }));
    expect(panel.getByRole('status')).toHaveTextContent('só o suporte do PedidoLocal');
    expect(panel.getByRole('switch', { name: 'Ver vendas e relatórios' })).not.toBeChecked();

    fireEvent.click(panel.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(updateTeamMemberAction).toHaveBeenCalledWith('tenant-1', 'bia', {
        role: 'ATTENDANT',
        permissions: attendantDefaults,
      }),
    );
  });

  it('mantém o rascunho e avisa quando o servidor recusa', async () => {
    vi.mocked(updateTeamMemberAction).mockResolvedValue({
      success: false,
      error: { code: 'AUTHORIZATION_ERROR', message: 'Sem permissão.' },
    });
    renderTeam();
    const panel = await open(/Ana Souza/);
    fireEvent.click(panel.getByRole('switch', { name: 'Usar o PDV' }));
    fireEvent.click(panel.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith('Sem permissão.'));
    expect(panel.getByRole('switch', { name: 'Usar o PDV' })).not.toBeChecked();
    expect(nav.refresh).not.toHaveBeenCalled();
  });

  it('pede confirmação antes de descartar mudanças', async () => {
    renderTeam();
    const panel = await open(/Ana Souza/);
    fireEvent.click(panel.getByRole('switch', { name: 'Usar o PDV' }));
    fireEvent.click(panel.getByRole('button', { name: 'Fechar' }));

    const confirm = within(await screen.findByRole('dialog', { name: 'Descartar as mudanças?' }));
    fireEvent.click(confirm.getByRole('button', { name: 'Descartar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(updateTeamMemberAction).not.toHaveBeenCalled();
  });

  it('confirma antes de pausar e de remover', async () => {
    renderTeam();
    const panel = await open(/Ana Souza/);
    fireEvent.click(panel.getByRole('button', { name: 'Pausar' }));
    expect(updateTeamMemberAction).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Pausar acesso' }));
    await waitFor(() =>
      expect(updateTeamMemberAction).toHaveBeenCalledWith('tenant-1', 'ana', { isActive: false }),
    );

    fireEvent.click(panel.getByRole('button', { name: 'Remover' }));
    expect(removeTeamMemberAction).not.toHaveBeenCalled();
    const confirm = within(await screen.findByRole('dialog', { name: /Remover Ana Souza/ }));
    fireEvent.click(confirm.getByRole('button', { name: 'Remover' }));
    await waitFor(() => expect(removeTeamMemberAction).toHaveBeenCalledWith('tenant-1', 'ana'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('mostra o próprio acesso sem nenhum controle', async () => {
    renderTeam();
    const panel = await open(/Zé Lima \(você\)/);
    expect(panel.getByText(/Ninguém muda o próprio acesso/)).toBeInTheDocument();
    expect(panel.queryByRole('switch')).toBeNull();
    expect(panel.queryByRole('radio')).toBeNull();
    expect(panel.queryByRole('button', { name: /Pausar|Remover/ })).toBeNull();
  });

  it('deixa o Super Admin escolher qualquer papel disponível', async () => {
    renderTeam({
      ...ownerTeam,
      assignableRoles: ['OWNER', 'MANAGER', 'ATTENDANT'],
      roleDefaults: { OWNER: everything, MANAGER: everything, ATTENDANT: attendantDefaults },
    });
    const panel = await open(/Ana Souza/);
    fireEvent.click(panel.getByRole('radio', { name: 'Proprietário' }));
    expect(panel.queryByRole('switch')).toBeNull();
    fireEvent.click(panel.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(updateTeamMemberAction).toHaveBeenCalledWith('tenant-1', 'ana', { role: 'OWNER' }),
    );
  });
});

describe('convites da equipe', () => {
  const link = { name: 'Lucas Rocha', phone: '5579999990000', url: 'https://x.com/convite#abc' };
  const withInvites: Team = {
    ...ownerTeam,
    invitableRoles: ['ATTENDANT'],
    invites: [
      {
        id: 'convite-1',
        name: 'Lucas Rocha',
        phone: link.phone,
        role: 'ATTENDANT',
        expiresAt: new Date('2026-12-24T18:00:00Z'),
      },
    ],
  };
  beforeEach(() => vi.clearAllMocks());

  it('cria o convite e entrega a mensagem pronta para o WhatsApp', async () => {
    vi.mocked(createTeamInviteAction).mockResolvedValue({ success: true, data: link });
    renderTeam({ ...withInvites, invites: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Convidar pessoa' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Criar convite' }));
    expect(screen.getByText('Digite o nome da pessoa.')).toBeInTheDocument();
    expect(screen.getByText('Digite um WhatsApp válido, com DDD.')).toBeInTheDocument();
    expect(createTeamInviteAction).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Lucas Rocha' } });
    fireEvent.change(screen.getByLabelText('WhatsApp'), { target: { value: '79999990000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar convite' }));

    const whatsapp = await screen.findByRole('link', { name: 'Enviar pelo WhatsApp' });
    const url = new URL(whatsapp.getAttribute('href')!);
    expect(url.origin + url.pathname).toBe('https://wa.me/5579999990000');
    expect(url.searchParams.get('text')).toContain(link.url);
    expect(url.searchParams.get('text')).toContain('Burger do Zé');
  });

  it('reenvia e cancela um convite pendente', async () => {
    vi.mocked(resendTeamInviteAction).mockResolvedValue({ success: true, data: link });
    vi.mocked(cancelTeamInviteAction).mockResolvedValue({ success: true, data: undefined });
    renderTeam(withInvites);
    fireEvent.click(screen.getByRole('button', { name: 'Reenviar convite de Lucas Rocha' }));
    expect(await screen.findByRole('dialog', { name: 'Link pronto' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar convite de Lucas Rocha' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar convite' }));
    await waitFor(() =>
      expect(cancelTeamInviteAction).toHaveBeenCalledWith('tenant-1', 'convite-1'),
    );
  });

  it('gera um link de novo PIN depois de confirmar', async () => {
    vi.mocked(createMemberPinLinkAction).mockResolvedValue({ success: true, data: link });
    renderTeam({ ...withInvites, members: [member({ pin: 'LOCKED', canCreatePin: true })] });
    const panel = await open(/Ana Souza/);
    expect(panel.getByText('PIN bloqueado depois de 5 erros')).toBeInTheDocument();
    fireEvent.click(panel.getByRole('button', { name: 'Gerar novo PIN' }));
    expect(createMemberPinLinkAction).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Gerar link' }));
    expect(await screen.findByRole('dialog', { name: 'Link pronto' })).toBeInTheDocument();
  });

  it('sem PIN configurado não oferece convite', () => {
    renderTeam();
    expect(screen.queryByRole('button', { name: 'Convidar pessoa' })).toBeNull();
  });
});

it('escreve o momento do acesso no fuso da loja', () => {
  const at = (value: string) => formatRecentMoment(new Date(value), now, timeZone);
  expect(at('2026-12-23T18:27:00Z')).toBe('agora mesmo');
  expect(at('2026-12-23T18:12:00Z')).toBe('hoje, 15:12');
  // 01:40 UTC do dia 23 ainda é dia 22 em São Paulo.
  expect(at('2026-12-23T01:40:00Z')).toBe('ontem, 22:40');
  expect(at('2026-12-12T15:00:00Z')).toBe('12 de dez.');
  expect(at('2025-12-12T15:00:00Z')).toContain('2025');
});
