import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Read-only server fixture: an existing store with an active fixed combo. No order is submitted.
const storeSlug = process.env.E2E_OFFERS_STORE_SLUG;
const comboName = process.env.E2E_OFFERS_COMBO_NAME ?? 'Combo XIS';
const componentFixture = process.env.E2E_OFFERS_COMPONENT_FIXTURE === 'true';

test.describe('gestão de ofertas — componente real isolado', () => {
  test.skip(!componentFixture, 'Usa somente a fixture sem escrita remota.');
  for (const width of [390, 1280])
    test(`revisão e recuperação em ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/management.html');
      await expect(page.getByRole('heading', { name: 'Gestão de ofertas' })).toBeVisible();
      await expect(
        page.getByRole('link', { name: 'Editar Entrega grátis para aproveitar o fim de semana' }),
      ).toHaveAttribute('href', '/dashboard/offers/offer');
      await page.getByRole('button', { name: 'Revisar oferta' }).click();
      const review = page.getByRole('region', { name: 'Confira antes de salvar' });
      await expect(review).toBeVisible();
      await expect(review).toContainText('2026-09-11');
      await expect(page.getByLabel('Nome para a equipe e para o cliente')).toHaveValue(
        'Entrega grátis para aproveitar o fim de semana',
      );
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
      await page.screenshot({
        path: testInfo.outputPath(`management-${width}.png`),
        fullPage: true,
      });
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
      await page.getByRole('button', { name: 'Confirmar alterações' }).click();
      await expect(
        page.getByText('Ambiente visual isolado: nenhuma alteração foi enviada.', { exact: true }),
      ).toBeVisible();
    });
});

test.describe(
  componentFixture ? 'componentes reais de ofertas — fixture isolada' : 'ofertas na aplicação real',
  () => {
    test.skip(
      !storeSlug && !componentFixture,
      'Defina E2E_OFFERS_STORE_SLUG para uma loja de testes com combo ativo.',
    );

    for (const viewport of [
      { width: 320, height: 640 },
      { width: 390, height: 844 },
      { width: 768, height: 600 },
      { width: 1280, height: 720 },
    ]) {
      test(`imagem, rolagem e controles alcançáveis em ${viewport.width}×${viewport.height}`, async ({
        page,
      }, testInfo) => {
        await page.setViewportSize(viewport);
        await page.goto(componentFixture ? '/' : `/${storeSlug}`);
        const section = page.getByRole('region', { name: 'Ofertas', exact: true });
        const offer = section
          .getByRole('button')
          .filter({ has: page.getByRole('heading', { name: comboName, exact: true }) });
        await expect(offer).toBeVisible();
        const frame = offer.locator('.storefront-product-image-frame');
        await expect(frame).toBeVisible();
        const frameBox = await frame.boundingBox();
        expect(frameBox!.height).toBeGreaterThan(80);
        expect(frameBox!.width).toBeGreaterThan(80);
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
          .toBe(true);
        await offer.scrollIntoViewIfNeeded();
        if (componentFixture) {
          const notices = page.getByRole('region', { name: 'Condições das ofertas' });
          await notices.scrollIntoViewIfNeeded();
          await expect(notices.getByRole('link')).toHaveAttribute('href', '/offers-preview/orders');
          const noticeAccessibility = await new AxeBuilder({ page })
            .include('.storefront-offer-eligibility')
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
            .analyze();
          expect(noticeAccessibility.violations).toEqual([]);
          await page.screenshot({ path: testInfo.outputPath(`eligibility-${viewport.width}.png`) });
          await offer.scrollIntoViewIfNeeded();
        }
        await page.screenshot({ path: testInfo.outputPath(`offers-${viewport.width}.png`) });

        await offer.click();
        const dialog = page.getByRole('dialog', { name: comboName, exact: true });
        const add = dialog.getByRole('button', { name: /Adicionar/ });
        await expect(add).toBeVisible();
        const geometry = await dialog.evaluate((element) => {
          const scroll = element.querySelector<HTMLElement>('.storefront-product-modal-scroll')!;
          const cta = element.querySelector<HTMLElement>('.storefront-product-modal-cta')!;
          const close = element.querySelector<HTMLElement>('.storefront-product-modal-close')!;
          const ctaRect = cta.getBoundingClientRect();
          const closeRect = close.getBoundingClientRect();
          return {
            overflow: getComputedStyle(scroll).overflowY,
            insideScroll: scroll.contains(cta),
            ctaTop: ctaRect.top,
            ctaBottom: ctaRect.bottom,
            ctaHeight: ctaRect.height,
            closeBottom: closeRect.bottom,
            scrollTop: scroll.getBoundingClientRect().top,
            height: innerHeight,
          };
        });
        expect(geometry.overflow).toBe('auto');
        expect(geometry.insideScroll).toBe(false);
        expect(geometry.ctaTop).toBeGreaterThanOrEqual(0);
        expect(geometry.ctaBottom).toBeLessThanOrEqual(geometry.height);
        expect(geometry.ctaHeight).toBeGreaterThanOrEqual(44);
        expect(geometry.closeBottom).toBeLessThanOrEqual(geometry.height);
        if (componentFixture)
          expect(geometry.scrollTop).toBeGreaterThanOrEqual(geometry.closeBottom);
        for (const control of await dialog
          .getByRole('group', { name: 'Quantidade de combos' })
          .getByRole('button')
          .all()) {
          const box = await control.boundingBox();
          expect(box!.width).toBeGreaterThanOrEqual(44);
          expect(box!.height).toBeGreaterThanOrEqual(44);
        }
        const notes = dialog.getByRole('textbox').last();
        if (await notes.count()) {
          await notes.fill('Teste local de rolagem; nenhum pedido será enviado.');
          await expect(add).toBeInViewport();
        }
        await page.screenshot({ path: testInfo.outputPath(`combo-${viewport.width}.png`) });
        const accessibility = await new AxeBuilder({ page })
          .include('[role="dialog"]')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze();
        expect(accessibility.violations).toEqual([]);
        if (componentFixture) {
          const units = dialog.getByRole('region', { name: /item [12] de 2/ });
          await units.nth(0).getByRole('radio', { name: 'Bem passado' }).click();
          await units
            .nth(0)
            .getByRole('checkbox', { name: /Bacon extra/ })
            .click();
          await units.nth(0).getByRole('textbox').fill('Sem cebola');
          await expect(
            units.nth(1).getByRole('checkbox', { name: /Bacon extra/ }),
          ).not.toBeChecked();
          await expect(add).toBeDisabled();
          await units.nth(1).getByRole('radio', { name: 'Ao ponto' }).click();
          await expect(add).toBeEnabled();
          await expect(add).toContainText('23,00');
          await expect(add).toBeInViewport();
        }
        await dialog.getByRole('button', { name: `Fechar configuração de ${comboName}` }).click();
        await expect(dialog).not.toBeVisible();
        await expect(offer).toBeFocused();
      });
    }
  },
);
