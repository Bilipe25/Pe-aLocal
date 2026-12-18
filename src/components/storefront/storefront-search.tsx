'use client';

import { Search, SlidersHorizontal, X } from 'lucide-react';
import type { ChangeEvent, KeyboardEvent, RefObject } from 'react';

interface StorefrontSearchProps {
  value: string;
  onChange: (value: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  onFilterClick?: () => void;
  activeFilterCount?: number;
  isBusy?: boolean;
}

export function StorefrontSearch({
  value,
  onChange,
  inputRef,
  onFilterClick,
  activeFilterCount = 0,
  isBusy = false,
}: StorefrontSearchProps) {
  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    onChange(event.target.value);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // "Buscar" no teclado do celular só fecha o teclado: os resultados já
    // aparecem enquanto o cliente digita.
    if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    }
  }

  function handleFocus() {
    // No celular o teclado cobre metade da tela: sobe o campo para o topo,
    // para os resultados aparecerem logo abaixo dele.
    // Navegadores antigos (e o jsdom dos testes) não têm matchMedia.
    if (typeof window.matchMedia !== 'function') return;
    if (!window.matchMedia('(max-width: 767px)').matches) return;
    const shell = inputRef?.current?.closest('.storefront-search-shell');
    if (!shell) return;
    const top = shell.getBoundingClientRect().top;
    if (Math.abs(top - 8) < 4) return;
    window.scrollTo({
      top: window.scrollY + top - 8,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }

  function handleClear() {
    onChange('');
    requestAnimationFrame(() => inputRef?.current?.focus());
  }

  return (
    <div className="storefront-search-shell" role="search">
      <div
        className={`storefront-search-wrap ${isBusy ? 'is-busy' : ''}`}
        aria-busy={isBusy || undefined}
      >
        <Search className="storefront-search-icon" aria-hidden="true" />
        <label htmlFor="storefront-search" className="sr-only">
          Buscar no cardápio
        </label>
        <input
          ref={inputRef}
          id="storefront-search"
          type="search"
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onFocus={handleFocus}
          placeholder="Buscar no cardápio"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
        />
        {value.length > 0 && (
          <button
            type="button"
            className="storefront-search-clear"
            onClick={handleClear}
            aria-label="Limpar busca"
          >
            <X aria-hidden="true" />
          </button>
        )}
      </div>
      {onFilterClick && (
        <button
          type="button"
          onClick={onFilterClick}
          className="storefront-filter-trigger"
          aria-label={
            activeFilterCount > 0
              ? `Abrir filtros, ${activeFilterCount} ativo${activeFilterCount > 1 ? 's' : ''}`
              : 'Abrir filtros'
          }
        >
          <SlidersHorizontal aria-hidden="true" />
          {activeFilterCount > 0 && (
            <span className="storefront-filter-count" aria-hidden="true">
              {activeFilterCount}
            </span>
          )}
        </button>
      )}
    </div>
  );
}
