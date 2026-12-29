import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AnnouncementComposer } from '@/features/announcements/components/announcement-composer';

const mocks = vi.hoisted(() => ({
  test: vi.fn(),
  save: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));
vi.mock('@/features/announcements/actions', () => ({ saveAnnouncementAction: mocks.save }));

vi.mock('@/features/announcements/send-test', () => ({ sendTestToThisDevice: mocks.test }));

const IDS = ['a', 'b', 'c'].map((key) => `00000000-0000-4000-8000-00000000000${key}`);
const audience = {
  stores: ['Brasa', 'Cantina', 'Doceria'].map((name, index) => ({ id: IDS[index]!, name })),
  trial: 2,
  overdue: 1,
};
const setup = (publicVapidKey: string | null = 'chave') =>
  render(
    <AnnouncementComposer audience={audience} editing={null} publicVapidKey={publicVapidKey} />,
  );
const write = (title = 'Relatórios novos', message = 'Veja o que mais vende.') => {
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: title } });
  fireEvent.change(screen.getByLabelText('Mensagem'), { target: { value: message } });
};
const review = () => fireEvent.click(screen.getByRole('button', { name: /^Revisar e/ }));

describe('Novo aviso do Super Admin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.save.mockResolvedValue({ success: true, data: undefined });
  });

  it('mostra a quantidade de cada público e pede confirmação antes de enviar', async () => {
    setup();
    expect(screen.getByRole('radio', { name: 'Todas 3' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Em teste 2' }));
    write();
    review();
    const dialog = await screen.findByRole('dialog', { name: 'Enviar para 2 lojas?' });
    expect(mocks.save).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enviar aviso' }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0]![0]).toMatchObject({
      type: 'NEWS',
      audience: 'TRIAL',
      expectedStores: 2,
      target: null,
      scheduledFor: null,
      bannerUntil: null,
    });
    await waitFor(() => expect(screen.getByLabelText('Título')).toHaveValue(''));
  });

  it('a prévia usa a linha do sininho e acompanha o texto', () => {
    setup();
    write('Título da prévia', 'Mensagem da prévia');
    expect(screen.getByText('Título da prévia')).toBeInTheDocument();
    expect(screen.getAllByText('Mensagem da prévia').length).toBeGreaterThan(1);
  });

  it('não abre a confirmação com campo vazio ou sem loja escolhida', () => {
    setup();
    fireEvent.click(screen.getByRole('radio', { name: 'Escolher lojas' }));
    review();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Escreva o título.')).toBeInTheDocument();
    expect(screen.getByText('Escreva a mensagem.')).toBeInTheDocument();
    expect(screen.getByText('Escolha uma loja.')).toBeInTheDocument();
  });

  it('faixa começa desligada e, ligada, exige data para acabar', () => {
    setup();
    const banner = screen.getByRole('switch', { name: 'Faixa no topo do painel' });
    expect(banner).not.toBeChecked();
    write();
    fireEvent.click(banner);
    review();
    expect(screen.getByText('Informe até quando a faixa aparece.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '3 dias' }));
    review();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('celular começa desligado, aparece na confirmação e vai junto quando ligado', async () => {
    setup();
    const push = screen.getByRole('switch', { name: 'Também no celular' });
    expect(push).not.toBeChecked();
    write();
    fireEvent.click(push);
    review();
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Também toca no celular.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enviar aviso' }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0]![0]).toMatchObject({ pushEnabled: true });
    await waitFor(() => expect(push).not.toBeChecked());
  });

  it('o teste vai só para este aparelho e não cria aviso', async () => {
    mocks.test.mockResolvedValue({ ok: true, message: 'Teste enviado para este aparelho.' });
    setup();
    const button = screen.getByRole('button', { name: 'Enviar teste para mim' });
    fireEvent.click(button);
    expect(mocks.test).not.toHaveBeenCalled();
    write('Título', 'Mensagem');
    fireEvent.click(button);
    expect(await screen.findByText('Teste enviado para este aparelho.')).toBeInTheDocument();
    expect(mocks.test).toHaveBeenCalledWith('chave', { title: 'Título', message: 'Mensagem' });
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('sem o push ligado no ambiente, não oferece celular nem teste', () => {
    setup(null);
    expect(screen.getByRole('switch', { name: 'Também no celular' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Enviar teste para mim' })).toBeNull();
  });

  it('sem conexão, tentar de novo usa a mesma chave e não repete o aviso', async () => {
    mocks.save.mockRejectedValueOnce(new Error('rede'));
    setup();
    write();
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      review();
      fireEvent.click(await screen.findByRole('button', { name: 'Enviar aviso' }));
      await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(attempt));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }
    const [first, second] = mocks.save.mock.calls.map(([input]) => input.requestKey);
    expect(second).toBe(first);
  });
});
