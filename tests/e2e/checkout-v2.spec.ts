import { expect as baseExpect, type Page, test } from '@playwright/test';

import { chooseRequiredOptionsInProductDialog, mutationsAllowed } from './helpers';

// A cotação consulta o banco remoto: os 5 s padrão não bastam.
const expect = baseExpect.configure({ timeout: 25_000 });

const storeSlug = process.env.E2E_STORE_SLUG;
const coveredPostalCode = process.env.E2E_DELIVERY_POSTAL_CODE;
const outsidePostalCode = process.env.E2E_OUTSIDE_DELIVERY_POSTAL_CODE;
const couponCode = process.env.E2E_COUPON_CODE;
const expiredOrderToken = process.env.E2E_EXPIRED_ORDER_TRACKING_TOKEN;

async function addFirstAvailableProduct(page: Page) {
  await page.goto(`/${storeSlug}`);
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key === 'pedidolocal-cart' || key.startsWith('pedidolocal-cart:')) {
        localStorage.removeItem(key);
      }
    }
    sessionStorage.clear();
  });
  await page.reload();

  const productCard = page.locator('.storefront-product-card:not(:disabled)').first();
  if ((await productCard.count()) === 0) return false;
  await productCard.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await chooseRequiredOptionsInProductDialog(page);

  const addButton = page.getByRole('button', { name: /Adicionar/ });
  if (await addButton.isDisabled()) return false;
  await addButton.click();
  await expect(page.getByRole('status').filter({ hasText: /na sacola/ })).toBeAttached();
  await page.goto(`/${storeSlug}/cart`);
  await expect(page.getByRole('heading', { name: 'Sua sacola' })).toBeVisible();
  return true;
}

/** A entrega ou retirada é escolhida na sacola; falso quando a loja não oferece. */
async function chooseFulfillment(page: Page, modality: 'Entrega' | 'Retirada') {
  const option = page
    .getByRole('group', { name: 'Entrega ou retirada' })
    .getByRole('button', { name: modality });
  if ((await option.count()) > 0) {
    await option.click();
    return true;
  }
  const fulfillment = page.getByRole('region', { name: 'Como quer receber' });
  return (
    (await fulfillment.getAttribute('data-modality')) ===
    (modality === 'Entrega' ? 'DELIVERY' : 'PICKUP')
  );
}

function zoneButtons(page: Page) {
  return page.getByRole('dialog', { name: 'Onde vamos entregar?' }).locator('li button');
}

async function openZones(page: Page) {
  await page.locator('[data-cart-place]').click();
  await expect(zoneButtons(page).first()).toBeVisible();
}

async function openCheckout(page: Page) {
  const checkoutLink = page.getByRole('link', { name: /^Continuar/ });
  await checkoutLink.waitFor({ timeout: 25_000 }).catch(() => undefined);
  if ((await checkoutLink.count()) === 0) return false;
  await checkoutLink.click();
  await expect(page.getByRole('heading', { name: 'Finalizar pedido' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pagamento' })).toBeVisible();
  return true;
}

async function fillCustomer(
  page: Page,
  customer = { name: 'Cliente E2E', phone: '(85) 99999-9999' },
) {
  await page.getByLabel('Nome', { exact: true }).fill(customer.name);
  await page.getByLabel('WhatsApp', { exact: true }).fill(customer.phone);
}

async function openDeliveryCheckout(page: Page) {
  if (!(await chooseFulfillment(page, 'Entrega'))) return false;
  if ((await page.locator('[data-cart-place]').count()) > 0) {
    await openZones(page);
    await zoneButtons(page).first().click();
  }
  return openCheckout(page);
}

const submitButton = (page: Page) => page.getByRole('button', { name: /^Enviar pedido/ });

/** Pedido de retirada preenchido, pronto para enviar. Não envia. */
async function fillPickupOrder(page: Page) {
  if (!(await chooseFulfillment(page, 'Retirada'))) return false;
  if (!(await openCheckout(page))) return false;
  await fillCustomer(page);

  const card = page.getByRole('radio', { name: /^Cartão/ });
  const cash = page.getByRole('radio', { name: /^Dinheiro/ });
  if ((await card.count()) > 0) {
    await card.check({ force: true });
  } else if ((await cash.count()) > 0) {
    await cash.check({ force: true });
    await page.getByRole('button', { name: 'Não preciso' }).click();
  } else {
    return false;
  }
  await expect(submitButton(page)).toContainText('R$');
  return true;
}

test.describe.serial('carrinho e checkout v2', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!storeSlug, 'E2E_STORE_SLUG não foi configurado.');
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 320, height: 720 });
  });

  test('mantém o pedido em uma página, responsivo e sem rolagem lateral', async ({ page }) => {
    const fits = () =>
      page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    test.skip(!(await addFirstAvailableProduct(page)), 'A loja E2E não possui produto disponível.');
    expect(await fits()).toBe(true);

    test.skip(!(await fillPickupOrder(page)), 'Retirada ou pagamento não configurado.');
    expect(await fits()).toBe(true);

    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(page.getByRole('complementary', { name: 'Resumo e envio' })).toBeVisible();
    expect(await fits()).toBe(true);
  });

  test('na entrega, diz o que falta e não envia sem o CEP', async ({ page }) => {
    test.skip(!(await addFirstAvailableProduct(page)), 'A loja E2E não possui produto disponível.');
    test.skip(!(await openDeliveryCheckout(page)), 'A loja E2E não oferece entrega.');
    await fillCustomer(page);
    await page.getByLabel('Rua', { exact: true }).fill('Rua E2E');
    await page.getByLabel('Número', { exact: true }).fill('100');
    await submitButton(page).click();

    await expect(page.getByText('Informe o CEP do endereço de entrega.')).toBeVisible();
    await expect(page.locator('#finish-status')).toContainText('CEP');
    await expect(page).toHaveURL(new RegExp(`/${storeSlug}/checkout`));
  });

  test('rejeita CEP incompatível com o bairro escolhido', async ({ page }) => {
    test.skip(!outsidePostalCode, 'E2E_OUTSIDE_DELIVERY_POSTAL_CODE não foi configurado.');
    test.skip(!(await addFirstAvailableProduct(page)), 'A loja E2E não possui produto disponível.');
    test.skip(!(await openDeliveryCheckout(page)), 'A loja E2E não oferece entrega.');

    await page.getByLabel('CEP', { exact: true }).fill(outsidePostalCode!);
    await expect(
      page.getByText(/não pertence à região escolhida|não está na área de entrega/i),
    ).toBeVisible();
  });

  test('aceita CEP compatível com um dos bairros', async ({ page }) => {
    test.skip(!coveredPostalCode, 'E2E_DELIVERY_POSTAL_CODE não foi configurado.');
    test.skip(!(await addFirstAvailableProduct(page)), 'A loja E2E não possui produto disponível.');
    test.skip(!(await openDeliveryCheckout(page)), 'A loja E2E não oferece entrega.');
    const change = page.getByRole('button', { name: /^Trocar/ }).first();
    test.skip((await change.count()) === 0, 'A loja E2E não possui mais de um bairro.');

    await change.click();
    await openZones(page);
    const zones = await zoneButtons(page).count();
    let accepted = false;
    for (let index = 0; index < zones && !accepted; index += 1) {
      if (index > 0) await openZones(page);
      await zoneButtons(page).nth(index).click();
      const postalInput = page.getByLabel('CEP', { exact: true });
      await postalInput.clear();
      const quoted = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/storefront/${storeSlug}/checkout/quote`) &&
          Boolean(response.request().postData()?.includes('deliveryPostalCode')),
      );
      await postalInput.fill(coveredPostalCode!);
      const quote = (await (await quoted).json()) as { deliveryZoneId?: string | null };
      accepted = Boolean(quote.deliveryZoneId);
    }
    expect(accepted).toBe(true);
  });

  test('aplica cupom pertencente à loja na sacola e mostra somente o desconto no pedido', async ({
    page,
  }) => {
    test.skip(!couponCode, 'E2E_COUPON_CODE não foi configurado.');
    test.skip(!(await addFirstAvailableProduct(page)), 'A loja E2E não possui produto disponível.');

    await page.getByRole('button', { name: 'Tenho um cupom' }).click();
    await page.getByLabel('Código do cupom').fill(couponCode!);
    await page.getByRole('button', { name: 'Aplicar' }).click();
    await expect(page.getByText(new RegExp(`Cupom ${couponCode} aplicado`, 'i'))).toBeVisible();

    test.skip(!(await fillPickupOrder(page)), 'Retirada ou pagamento não configurado.');
    await page.getByRole('button', { name: /Ver resumo do pedido/ }).click();
    await expect(page.getByText(new RegExp(`Desconto ${couponCode}`, 'i'))).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Cupom' })).toHaveCount(0);
  });

  test('rejeita cupom inexistente sem alterar o total autoritativo', async ({ page }) => {
    test.skip(!(await addFirstAvailableProduct(page)), 'A loja E2E não possui produto disponível.');

    await page.getByRole('button', { name: 'Tenho um cupom' }).click();
    await page.getByLabel('Código do cupom').fill('CUPOM-INEXISTENTE-E2E');
    await page.getByRole('button', { name: 'Aplicar' }).click();
    await expect(
      page.getByRole('main').getByRole('alert').filter({ hasText: /cupom/i }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Revise o cupom' })).toBeDisabled();
  });

  test('mantém o reconhecimento mascarado fora de HTML e storage e restaura o foco', async ({
    page,
  }) => {
    const fullAddress = 'Rua das Flores, 182, apto 301, CEP 60123-456';
    const opaqueReference = 'r'.repeat(43);
    const recognitionRequests: unknown[] = [];

    await page.route(`**/api/storefront/${storeSlug}/checkout/recognition`, async (route) => {
      const method = route.request().method();
      if (method === 'POST') {
        recognitionRequests.push(route.request().postDataJSON());
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            recognized: true,
            maskedName: 'João M***',
            maskedPhone: '(85) *****-**99',
            maskedAddresses: [
              {
                opaqueReference,
                label: 'Casa',
                maskedAddress: 'Rua das F******, nº *** — Centro',
                isDefault: true,
                lastUsedLabel: 'Usado recentemente',
                requiresDeliveryZoneSelection: false,
              },
            ],
          }),
        });
        return;
      }
      if (method === 'PATCH') {
        recognitionRequests.push(route.request().postDataJSON());
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            confirmed: true,
            mode: 'SAVED_ADDRESS',
            opaqueReference,
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ recognized: false, message: '' }),
      });
    });

    test.skip(!(await addFirstAvailableProduct(page)), 'A loja E2E não possui produto disponível.');
    test.skip(!(await openDeliveryCheckout(page)), 'A loja E2E não oferece entrega.');
    await fillCustomer(page, { name: 'João Martins', phone: '(85) 99999-9999' });
    const savedAddressButton = page.getByRole('button', { name: /Usar endereço salvo/ });
    await savedAddressButton.click();

    const dialog = page.getByRole('dialog', { name: /Bem-vindo de volta/ });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('radio', { name: /Casa/ })).toBeFocused();
    await expect(dialog).toContainText('Rua das F******, nº *** — Centro');
    await expect(page.locator('html')).not.toContainText(fullAddress);
    expect(await page.locator('html').evaluate((element) => element.outerHTML)).not.toContain(
      opaqueReference,
    );

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(savedAddressButton).toBeFocused();

    await savedAddressButton.click();
    await expect(dialog).toBeVisible();
    await page.locator('.customer-recognition-overlay').click({ position: { x: 4, y: 4 } });
    await expect(dialog).toBeHidden();
    await expect(savedAddressButton).toBeFocused();

    await savedAddressButton.click();
    await dialog.getByRole('button', { name: 'Sim, continuar' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Rua das F******, nº *** — Centro').first()).toBeVisible();

    const persisted = await page.evaluate(() =>
      JSON.stringify({
        local: Object.fromEntries(Object.entries(localStorage)),
        session: Object.fromEntries(Object.entries(sessionStorage)),
      }),
    );
    expect(persisted).not.toContain('João Martins');
    expect(persisted).not.toContain('85999999999');
    expect(persisted).not.toContain(fullAddress);
    expect(persisted).not.toContain(opaqueReference);
    expect(JSON.stringify(recognitionRequests)).not.toContain(fullAddress);
    expect(recognitionRequests).toContainEqual({
      action: 'CONFIRM_ADDRESS',
      opaqueReference,
    });
  });

  test('exige aceite explícito quando o fingerprint da cotação muda', async ({ page }) => {
    test.skip(
      !mutationsAllowed(),
      'Use E2E_ALLOW_MUTATIONS=true somente em uma loja descartável de staging.',
    );
    await page.route(`**/api/storefront/${storeSlug}/checkout/quote`, async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as Record<string, unknown>;
      if (response.ok()) body.quoteFingerprint = '0'.repeat(64);
      await route.fulfill({ response, json: body });
    });

    test.skip(!(await addFirstAvailableProduct(page)), 'A loja E2E não possui produto disponível.');
    test.skip(!(await fillPickupOrder(page)), 'Retirada ou pagamento não configurado.');

    await page.getByRole('button', { name: /^Enviar pedido/ }).click();
    await expect(page.getByText('O pedido mudou antes do envio.')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Aceitar/ })).toBeVisible();
  });

  test('não serializa a comanda quando o token público expirou', async ({ page }) => {
    test.skip(!expiredOrderToken, 'E2E_EXPIRED_ORDER_TRACKING_TOKEN não foi configurado.');
    await page.goto(`/${storeSlug}/order/${expiredOrderToken}`);

    await expect(page.getByRole('heading', { name: 'Acompanhamento indisponível' })).toBeVisible();
    await expect(page.getByText('Itens do pedido')).toHaveCount(0);
    await expect(page.getByText(/Pedido #\d+/)).toHaveCount(0);
  });
});
