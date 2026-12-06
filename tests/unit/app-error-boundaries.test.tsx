import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import DashboardError from '@/app/(dashboard)/dashboard/error';
import RootError from '@/app/error';

describe('telas de erro da aplicação', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('mostra o painel com tentativa, retorno e código do suporte sem expor a mensagem técnica', () => {
    const reset = vi.fn();
    const error = Object.assign(new Error('relation "orders" does not exist'), {
      digest: 'abc123',
    });

    render(<DashboardError error={error} reset={reset} />);

    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível carregar esta tela');
    expect(screen.getByText('abc123')).toBeVisible();
    expect(screen.queryByText(/does not exist/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Voltar ao painel' })).toHaveAttribute(
      'href',
      '/dashboard',
    );

    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/ }));
    expect(reset).toHaveBeenCalledOnce();
    expect(console.error).toHaveBeenCalledWith('[DASHBOARD_SEGMENT_ERROR]', { digest: 'abc123' });
  });

  it('cobre as demais áreas com retorno ao início', () => {
    render(<RootError error={new Error('boom')} reset={vi.fn()} />);

    expect(
      screen.getByRole('heading', { name: 'Não foi possível carregar esta página' }),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ir para o início' })).toHaveAttribute('href', '/');
    expect(screen.queryByText(/Código para o suporte/)).toBeNull();
  });
});
