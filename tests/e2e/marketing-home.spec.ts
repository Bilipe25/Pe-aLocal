import { expect, test } from '@playwright/test';

test('oferta cabe no celular e abre o cadastro Essencial', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const start = page.locator('[data-track="cta_click"][data-track-location="hero"]');
  await expect(start).toBeInViewport();
  await start.click();
  await expect(page.locator('select[name=plan]')).toHaveValue('essencial');
  await page.goto('/comecar');
  await expect(page.locator('select[name=plan]')).toHaveValue('essencial');
});

test('simulação e cadastro respeitam o plano escolhido', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sua loja', exact: true }).click();
  await expect(page.getByText('Novo pedido', { exact: true })).toBeVisible();
  await page.getByRole('radio', { name: /Completo/ }).check();
  await expect(page.locator('#economia select')).toHaveValue('completo');
  await page.locator('#economia select').selectOption('profissional');
  await expect(page.getByRole('radio', { name: /^Profissional/ })).toBeChecked();
  await page.locator('[data-track="plan_click"]').click();
  await expect(page.locator('select[name=plan]')).toHaveValue('profissional');
});
