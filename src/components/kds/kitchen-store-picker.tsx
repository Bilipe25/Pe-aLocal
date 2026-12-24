import { ChevronRight, Store } from 'lucide-react';

import { selectStoreAction } from '@/features/stores/actions';

/** Escolha da loja para quem é da cozinha de um dono com mais de uma. */
export function KitchenStorePicker({ stores }: { stores: { id: string; name: string }[] }) {
  return (
    <main className="mx-auto max-w-lg px-4 py-8">
      <h1 className="font-display text-text-primary text-2xl leading-tight font-semibold text-balance">
        Em qual cozinha você está?
      </h1>
      <p className="text-text-secondary mt-1 text-sm">Este aparelho lembra da sua escolha.</p>
      <ul className="mt-5 space-y-2">
        {stores.map((store) => (
          <li key={store.id}>
            <form action={selectStoreAction}>
              <input type="hidden" name="storeId" value={store.id} />
              <input type="hidden" name="returnTo" value="/dashboard/kds" />
              <button
                type="submit"
                className="bg-surface shadow-card text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-600 flex min-h-16 w-full items-center gap-3 rounded-xl px-4 text-left font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
              >
                <Store className="text-text-secondary size-5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 wrap-anywhere">{store.name}</span>
                <ChevronRight className="text-text-muted size-5 shrink-0" aria-hidden="true" />
              </button>
            </form>
          </li>
        ))}
      </ul>
    </main>
  );
}
