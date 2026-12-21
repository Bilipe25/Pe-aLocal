import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  updateStore: vi.fn(),
  push: vi.fn(),
  query: '',
  refresh: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@/features/stores/actions', () => ({ updateStoreAction: mocks.updateStore }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard/stores/store-1/general',
  useSearchParams: () => new URLSearchParams(mocks.query),
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));
vi.mock('sonner', () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));

import { FormSubmitButton } from '@/components/shared/form-submit-button';
import { PreservingForm } from '@/components/shared/preserving-form';
import { StoreGeneralForm } from '@/features/stores/components/store-general-form';

const store = {
  name: 'Burger do Zé',
  slug: 'burger-do-ze',
  description: 'Hambúrgueres artesanais',
  phone: null,
  whatsapp: null,
};

describe('PreservingForm', () => {
  beforeEach(() => vi.clearAllMocks());

  it('mantém os valores digitados depois que a ação termina', async () => {
    const action = vi.fn().mockResolvedValue({ success: false });
    render(
      <PreservingForm action={action}>
        <label htmlFor="name">Nome</label>
        <input id="name" name="name" defaultValue="Antigo" />
        <FormSubmitButton>Salvar</FormSubmitButton>
      </PreservingForm>,
    );

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Novo nome' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(action).toHaveBeenCalledOnce());
    const [formData, form] = action.mock.calls[0]!;
    expect((formData as FormData).get('name')).toBe('Novo nome');
    expect(form).toBeInstanceOf(HTMLFormElement);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Salvar' })).toBeEnabled());
    expect(screen.getByLabelText('Nome')).toHaveValue('Novo nome');
  });

  it('mostra o estado de envio e ignora um segundo envio enquanto salva', async () => {
    let resolve: () => void = () => undefined;
    const action = vi.fn(() => new Promise<void>((done) => (resolve = done)));
    render(
      <PreservingForm action={action} aria-label="Formulário">
        <input name="name" defaultValue="Loja" />
        <FormSubmitButton pendingLabel="Salvando…">Salvar</FormSubmitButton>
      </PreservingForm>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    const pendingButton = await screen.findByRole('button', { name: 'Salvando…' });
    expect(pendingButton).toBeDisabled();

    fireEvent.submit(screen.getByRole('form', { name: 'Formulário' }));
    expect(action).toHaveBeenCalledOnce();

    await act(async () => resolve());
    expect(await screen.findByRole('button', { name: 'Salvar' })).toBeEnabled();
  });
});

describe('StoreGeneralForm', () => {
  beforeEach(() => {
    mocks.query = '';
    vi.clearAllMocks();
  });
  it('só avança no guia após salvar com sucesso', async () => {
    mocks.query = 'setup=1';
    mocks.updateStore
      .mockResolvedValueOnce({ success: false, error: { message: 'Revise o nome' } })
      .mockResolvedValueOnce({ success: true, data: { configurationVersion: 4 } });
    render(
      <StoreGeneralForm
        publicUrl="https://pedido.local/burger-do-ze"
        storeId="store-1"
        expectedConfigurationVersion={3}
        store={store}
      />,
    );
    fireEvent.change(screen.getByLabelText('Nome da loja'), { target: { value: 'Burger Centro' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar e continuar' }));
    await screen.findByRole('alert');
    expect(mocks.push).not.toHaveBeenCalled();
    const retry = await screen.findByRole('button', { name: 'Salvar e continuar' });
    expect(retry).toBeEnabled();
    fireEvent.click(retry);
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith('/dashboard/stores/store-1/address?setup=1'),
    );
  });

  it('não apaga a edição quando o servidor rejeita os dados', async () => {
    mocks.updateStore.mockResolvedValue({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: 'Revise os campos destacados.', details: [] },
      formError: 'Revise os campos destacados.',
      fieldErrors: { slug: ['Este slug é reservado.'] },
    });

    render(
      <StoreGeneralForm
        publicUrl="https://pedido.local/burger-do-ze"
        storeId="store-1"
        expectedConfigurationVersion={3}
        store={store}
      />,
    );

    fireEvent.change(screen.getByLabelText('Nome da loja'), {
      target: { value: 'Burger do Zé Centro' },
    });
    fireEvent.change(screen.getByLabelText('Link do cardápio'), { target: { value: 'admin' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => expect(mocks.updateStore).toHaveBeenCalledOnce());
    expect(await screen.findByRole('alert')).toHaveTextContent('Revise os campos destacados.');
    expect(screen.getByLabelText('Link do cardápio')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Nome da loja')).toHaveValue('Burger do Zé Centro');
    expect(screen.getByLabelText('Link do cardápio')).toHaveValue('admin');
    expect(await screen.findByText('Alterações não salvas')).toBeVisible();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('mantém os valores salvos no formulário após sucesso', async () => {
    mocks.updateStore.mockResolvedValue({
      success: true,
      data: { configurationVersion: 4 },
      configurationVersion: 4,
      message: 'Alterações salvas.',
    });

    render(
      <StoreGeneralForm
        publicUrl="https://pedido.local/burger-do-ze"
        storeId="store-1"
        expectedConfigurationVersion={3}
        store={store}
      />,
    );

    fireEvent.change(screen.getByLabelText('Descrição'), {
      target: { value: 'Agora com entrega' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce());
    expect(mocks.updateStore).toHaveBeenCalledWith('store-1', 3, expect.any(FormData));
    expect(screen.getByLabelText('Descrição')).toHaveValue('Agora com entrega');
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Salvar alterações', hidden: true }),
      ).not.toBeVisible();
    });
  });
});
