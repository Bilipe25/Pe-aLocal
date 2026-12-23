import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { OptionGroupSelector } from '@/components/storefront/option-group-selector';
import type { SelectedOption } from '@/stores/cart-store';
import type { PublicStorefrontOptionGroupDto } from '@/types/storefront';

const requiredGroup: PublicStorefrontOptionGroupDto = {
  id: 'size',
  title: 'Escolha o tamanho',
  description: null,
  isRequired: true,
  isMultiple: false,
  minSelections: 1,
  maxSelections: 1,
  options: [
    { id: 'small', name: 'Pequeno', price: 0 },
    { id: 'large', name: 'Grande', price: 500 },
  ],
};

function ControlledSelector({ group = requiredGroup }: { group?: PublicStorefrontOptionGroupDto }) {
  const [selected, setSelected] = useState<SelectedOption[]>([]);
  return <OptionGroupSelector group={group} selected={selected} onChange={setSelected} />;
}

describe('seletor de opções do storefront', () => {
  it('implementa roving tabindex e navegação de radiogroup por setas', () => {
    render(<ControlledSelector />);

    const small = screen.getByRole('radio', { name: 'Pequeno' });
    const large = screen.getByRole('radio', { name: /Grande/ });
    expect(screen.getByRole('radiogroup')).toHaveAttribute('aria-required', 'true');
    expect(small).toHaveAttribute('tabindex', '0');
    expect(large).toHaveAttribute('tabindex', '-1');

    small.focus();
    fireEvent.keyDown(small, { key: 'ArrowDown' });

    expect(large).toHaveFocus();
    expect(large).toHaveAttribute('aria-checked', 'true');
    expect(large).toHaveAttribute('tabindex', '0');
    expect(small).toHaveAttribute('tabindex', '-1');
  });

  it('não limpa uma escolha obrigatória ao tocar novamente', () => {
    render(<ControlledSelector />);

    const small = screen.getByRole('radio', { name: 'Pequeno' });
    fireEvent.click(small);
    fireEvent.click(small);

    expect(small).toHaveAttribute('aria-checked', 'true');
  });

  it('na pizza mostra o progresso, a fração de cada sabor e o preço montado', () => {
    render(
      <ControlledSelector
        group={{
          id: 'flavors',
          title: 'Sabores',
          description: null,
          isRequired: true,
          isMultiple: true,
          minSelections: 2,
          maxSelections: 2,
          pricingMode: 'AVERAGE',
          options: [
            { id: 'calabresa', name: 'Calabresa', price: 4890 },
            { id: 'margherita', name: 'Margherita', price: 4290 },
          ],
        }}
      />,
    );

    expect(screen.getByText('Obrigatório')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /Calabresa/ }));
    expect(screen.getByText('1 de 2')).toBeInTheDocument();
    expect(screen.getByText('½ Calabresa')).toBeInTheDocument();
    expect(screen.getByText('Falta escolher 1 sabor.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: /Margherita/ }));
    const summary = screen.getByRole('status');
    expect(
      within(summary)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['½ Calabresa', '½ Margherita']);
    expect(summary.querySelectorAll('.pizza-split-slice')).toHaveLength(2);
    expect(screen.getByText(/45,90.*desmarque um sabor/)).toBeInTheDocument();
  });
});
