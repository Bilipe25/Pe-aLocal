import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AddTenantMemberForm,
  CreateStoreForm,
  CreateTenantForm,
} from '@/components/admin/tenant-provisioning-forms';
import {
  addTenantMemberAction,
  createStoreAction,
  createTenantAction,
} from '@/features/admin/actions';

const nav = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => nav }));
vi.mock('sonner', () => ({ toast: toasts }));
vi.mock('@/features/admin/actions', () => ({
  createTenantAction: vi.fn(),
  createStoreAction: vi.fn(),
  addTenantMemberAction: vi.fn(),
}));

function fill(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('formulários de cadastro do admin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sugere o endereço da loja pelo nome e envia o cadastro completo', async () => {
    vi.mocked(createTenantAction).mockResolvedValue({
      success: true,
      data: { tenantId: 'tenant-9' },
    });
    render(<CreateTenantForm />);

    fill('Nome do estabelecimento', 'Burger do Zé');
    fill('Nome completo', 'José Silva');
    fill('E-mail de acesso', 'jose@exemplo.com');
    fill('Senha inicial', 'SenhaInicial123');
    fill('Nome da loja', 'Burger do Zé Centro');

    expect(screen.getByLabelText('Endereço do cardápio')).toHaveValue('burger-do-ze-centro');
    expect(screen.getByText('/burger-do-ze-centro')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Criar estabelecimento' }));

    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/admin/tenants/tenant-9'));
    const formData = vi.mocked(createTenantAction).mock.calls[0]![0];
    expect(Object.fromEntries(formData)).toMatchObject({
      tenantName: 'Burger do Zé',
      ownerEmail: 'jose@exemplo.com',
      ownerPassword: 'SenhaInicial123',
      storeSlug: 'burger-do-ze-centro',
      // Já vem marcado, sem clique.
      billingSituation: 'TRIAL',
    });
  });

  it('mantém o que foi digitado e marca o campo com erro quando o servidor recusa', async () => {
    vi.mocked(createTenantAction).mockResolvedValue({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Revise os campos destacados.',
        details: [{ field: 'storeSlug', message: 'Este slug é reservado.' }],
      },
    });
    render(<CreateTenantForm />);

    fill('Nome do estabelecimento', 'Painel');
    fill('Nome completo', 'José Silva');
    fill('E-mail de acesso', 'jose@exemplo.com');
    fill('Senha inicial', 'SenhaInicial123');
    fill('Nome da loja', 'Dashboard');
    fireEvent.click(screen.getByRole('button', { name: 'Criar estabelecimento' }));

    expect(await screen.findByText('Este slug é reservado.')).toBeVisible();
    expect(screen.getByLabelText('Endereço do cardápio')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Nome do estabelecimento')).toHaveValue('Painel');
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('gera uma senha inicial visível para ser repassada', () => {
    render(<CreateTenantForm />);
    const password = screen.getByLabelText('Senha inicial');
    expect(password).toHaveAttribute('type', 'password');

    fireEvent.click(screen.getByRole('button', { name: 'Gerar' }));

    expect(password).toHaveAttribute('type', 'text');
    expect((password as HTMLInputElement).value).toMatch(/^[A-Za-z0-9]{14}$/);
  });

  it('abre a criação de loja sob demanda e atualiza a página ao concluir', async () => {
    vi.mocked(createStoreAction).mockResolvedValue({ success: true, data: { storeId: 's-2' } });
    render(<CreateStoreForm tenantId="tenant-1" />);

    expect(screen.queryByLabelText('Nome da loja')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar loja' }));
    fill('Nome da loja', 'Filial Norte');
    fireEvent.click(screen.getByLabelText(/Isenta/));
    fireEvent.click(screen.getByRole('button', { name: 'Criar loja' }));

    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
    const [tenantId, formData] = vi.mocked(createStoreAction).mock.calls[0]!;
    expect(tenantId).toBe('tenant-1');
    expect(formData.get('billingSituation')).toBe('EXEMPT');
    expect(screen.getByRole('button', { name: 'Adicionar loja' })).toBeVisible();
  });

  it('dá acesso com o papel escolhido e explica quando a conta já existia', async () => {
    vi.mocked(addTenantMemberAction).mockResolvedValue({
      success: true,
      data: { createdAccount: false },
    });
    render(<AddTenantMemberForm tenantId="tenant-1" />);

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar pessoa' }));
    fill('Nome', 'Ana');
    fill('E-mail de acesso', 'ana@exemplo.com');
    fireEvent.click(screen.getByLabelText(/Atendente/));
    fireEvent.click(screen.getByRole('button', { name: 'Dar acesso' }));

    await waitFor(() =>
      expect(toasts.success).toHaveBeenCalledWith(expect.stringContaining('já existia')),
    );
    const formData = vi.mocked(addTenantMemberAction).mock.calls[0]![1];
    expect(formData.get('role')).toBe('ATTENDANT');
    expect(formData.get('email')).toBe('ana@exemplo.com');
  });
});
