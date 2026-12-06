import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { OfferEligibilityNotices } from '@/components/storefront/offer-eligibility-notices';

afterEach(cleanup);
describe('condições das ofertas', () => {
  it('não adiciona ruído quando todas as ofertas são elegíveis', () => {
    const { container } = render(<OfferEligibilityNotices storeSlug="loja" />);
    expect(container).toBeEmptyDOMElement();
  });
  it('explica a recuperação e preservação da sacola quando precisa confirmar acesso', () => {
    render(
      <OfferEligibilityNotices
        storeSlug="loja"
        notices={[
          {
            offerId: 'offer',
            name: 'Oferta da semana',
            code: 'IDENTITY_REQUIRED',
            message: 'Confirme seu acesso para usar esta oferta.',
          },
        ]}
      />,
    );
    expect(screen.getByRole('region', { name: 'Condições das ofertas' })).toHaveAttribute(
      'aria-live',
      'polite',
    );
    expect(screen.getByRole('link', { name: 'Confirmar acesso em Meus pedidos' })).toHaveAttribute(
      'href',
      '/loja/orders',
    );
    expect(screen.getByText(/Sua sacola será mantida/)).toBeVisible();
  });
  it('não promete que autenticação resolverá um limite esgotado', () => {
    render(
      <OfferEligibilityNotices
        storeSlug="loja"
        notices={[
          {
            offerId: 'offer',
            name: 'Oferta da semana',
            code: 'LIMIT_REACHED',
            message: 'O limite desta oferta foi atingido.',
          },
        ]}
      />,
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText(/remova-o da sacola/)).toBeVisible();
  });
});
