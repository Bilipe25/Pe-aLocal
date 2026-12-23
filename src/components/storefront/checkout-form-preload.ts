type CheckoutFormComponent =
  (typeof import('@/components/storefront/checkout-form'))['CheckoutForm'];

let loaded: CheckoutFormComponent | null = null;

/** Código do formulário de finalizar. A sacola o adianta; o checkout só usa. */
export async function loadCheckoutForm() {
  const { CheckoutForm } = await import('@/components/storefront/checkout-form');
  // Só no navegador: no servidor a memória é de todos e mudaria o HTML da página.
  if (typeof window !== 'undefined') loaded = CheckoutForm;
  return CheckoutForm;
}

/** Já baixado, o formulário aparece direto, sem o esqueleto piscar antes. */
export function getLoadedCheckoutForm() {
  return loaded;
}
