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

test('do cardápio ao balcão, o pedido é local e o total é preservado', async ({ page }) => {
  await page.goto('/');
  const demo = page.locator('#como-funciona');
  await demo.getByRole('button', { name: 'Pizzaria' }).click();
  await demo.getByRole('button', { name: 'Aumentar quantidade' }).click();
  await demo.getByRole('checkbox').check();
  await demo.getByRole('button', { name: /Simular pedido.*107,70/ }).click();
  await expect(demo.getByText(/107,70/)).toBeVisible();
  await demo.getByRole('button', { name: 'Iniciar preparo' }).click();
  await expect(demo.getByText('Em preparo')).toBeVisible();
  await demo.getByRole('button', { name: 'Marcar como pronto' }).click();
  await expect(demo.getByText('Pronto para retirada')).toBeVisible();
  await expect(demo.getByRole('link', { name: /Criar meu cardápio/ })).toHaveAttribute(
    'href',
    '/comecar?plano=essencial',
  );
  await demo.getByRole('button', { name: 'Simular de novo' }).click();
  await expect(demo.getByRole('checkbox')).not.toBeChecked();
  await expect(demo.getByRole('button', { name: /Simular pedido.*49,90/ })).toBeVisible();
});

test('o cadastro permite corrigir a loja antes de confirmar a conta', async ({ page }) => {
  await page.goto('/comecar?plano=profissional');
  await page.getByLabel('Nome da loja').fill('Pão da Vila');
  await page.getByLabel('WhatsApp da loja').fill('85988881111');
  await page.getByRole('button', { name: /Continuar/ }).click();
  await expect(page.getByRole('heading', { name: 'Crie seu acesso' })).toBeVisible();
  await page.getByRole('button', { name: 'Voltar' }).click();
  await expect(page.getByLabel('Nome da loja')).toHaveValue('Pão da Vila');
  await expect(page.locator('select[name=plan]')).toHaveValue('profissional');
});
