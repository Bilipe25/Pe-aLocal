/** Esqueleto da lista de produtos: mesma forma da tela, sem pular ao carregar. */
export default function CatalogLoading() {
  const bone = 'bg-[#E7E2DA] dark:bg-white/10 animate-pulse';
  return (
    <div aria-busy="true" aria-live="polite">
      <div className="pt-1 pb-1 xl:pb-5">
        <h1 className="font-display text-text-primary text-[1.875rem] leading-tight font-semibold xl:text-4xl">
          Produtos
        </h1>
        <p className="text-text-secondary mt-0.5 text-[0.8125rem] xl:text-[0.9375rem]">
          Carregando o catálogo…
        </p>
      </div>
      <div className="flex gap-2 pt-2 pb-3 xl:hidden" aria-hidden="true">
        <span className={`h-11 w-[5.25rem] rounded-full ${bone}`} />
        <span className={`h-11 w-28 rounded-full ${bone}`} />
        <span className={`h-11 w-[8.25rem] rounded-full ${bone}`} />
      </div>
      <div className="flex flex-col gap-3 xl:gap-4" aria-hidden="true">
        {[3, 2].map((rows, card) => (
          <div key={card} className="border-border bg-surface rounded-[0.875rem] border">
            <div className="flex min-h-14 items-center px-4">
              <span className={`h-4 w-[45%] rounded ${bone}`} />
            </div>
            {Array.from({ length: rows }, (_, row) => (
              <div
                key={row}
                className="flex min-h-[4.5rem] items-center gap-3 border-t border-[rgb(28_25_21/0.07)]! px-3 dark:border-white/[0.07]!"
              >
                <span className={`size-[3.25rem] shrink-0 rounded-[0.625rem] ${bone}`} />
                <span className="flex flex-1 flex-col gap-2">
                  <span className={`h-3.5 w-[60%] rounded ${bone}`} />
                  <span className={`h-3 w-[40%] rounded ${bone}`} />
                </span>
                <span className={`mr-4 h-[1.625rem] w-11 rounded-full ${bone}`} />
              </div>
            ))}
          </div>
        ))}
      </div>
      <span className="sr-only">Carregando o catálogo…</span>
    </div>
  );
}
