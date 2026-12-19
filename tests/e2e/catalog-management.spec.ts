import { test, expect } from '@playwright/test';
import { credentialsFromEnv, loginAs } from './helpers';

test.describe('Gerenciamento do Catálogo no Painel', () => {
  test('navega pelo catálogo, realiza busca e acessa itens arquivados', async ({
    page,
    isMobile,
  }) => {
    const credentials = credentialsFromEnv('OWNER');
    test.skip(!credentials, 'Credenciais E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD não configuradas.');

    if (!credentials) return;

    await loginAs(page, credentials);
    await page.goto('/dashboard/catalog');

    await expect(page.getByRole('heading', { name: 'Produtos', level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Categorias', exact: true })).toBeVisible();

    // Celular: busca e "+ Produto" na barra de baixo. Computador: busca no topo da lista.
    const searchInput = page.getByPlaceholder(
      isMobile ? 'Buscar produto' : 'Buscar produto pelo nome',
      { exact: true },
    );
    await expect(searchInput).toBeVisible();
    await expect(
      page.getByRole('link', { name: isMobile ? 'Produto' : 'Novo produto', exact: true }),
    ).toBeVisible();

    await searchInput.fill('ItemInexistenteParaTeste999');
    await expect(page.getByText(/Nenhum produto com/i)).toBeVisible();
    await searchInput.fill('');

    // Arquivados fica no ⋯: folha de baixo no celular, menu no computador.
    if (isMobile) {
      await page.getByRole('button', { name: 'Mais ações do catálogo' }).click();
      const sheet = page.getByRole('dialog', { name: 'Catálogo' });
      await expect(sheet.getByRole('link', { name: 'Nova categoria' })).toBeVisible();
      await sheet.getByRole('link', { name: 'Arquivados' }).click();
    } else {
      await expect(page.getByRole('link', { name: 'Nova categoria', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Mais ações: organizar ordem, arquivados' }).click();
      await page.getByRole('menuitem', { name: 'Arquivados' }).click();
    }
    await expect(page).toHaveURL(/\/dashboard\/catalog\/archived/);
    await expect(page.getByRole('heading', { level: 1, name: 'Arquivados' })).toBeVisible();

    await page.getByRole('link', { name: /Voltar ao catálogo/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/catalog/);
  });
});
