import { expect, type Page } from '@playwright/test';

export interface TestCredentials {
  email: string;
  password: string;
}

export async function loginAs(page: Page, credentials: TestCredentials) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(credentials.email);
  await page.getByLabel('Senha').fill(credentials.password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).not.toHaveURL(/\/login(?:\?|$)/);
}

export function credentialsFromEnv(prefix: 'SUPER_ADMIN' | 'OWNER'): TestCredentials | null {
  const email = process.env[`E2E_${prefix}_EMAIL`];
  const password = process.env[`E2E_${prefix}_PASSWORD`];
  return email && password ? { email, password } : null;
}

export function mutationsAllowed() {
  return process.env.E2E_ALLOW_MUTATIONS === 'true';
}

export async function chooseRequiredOptionsInProductDialog(page: Page) {
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.storefront-product-modal-load-state')).toBeHidden();
  // O aviso "Obrigatório" some do grupo assim que ele é respondido.
  const pending = dialog.locator('section').filter({ hasText: 'Obrigatório' });
  for (let guard = 0; guard < 10 && (await pending.count()) > 0; guard += 1) {
    await pending
      .first()
      .locator('[role="radio"], [role="checkbox"][aria-checked="false"]')
      .first()
      .click();
  }
}
