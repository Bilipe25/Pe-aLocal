import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: 'combos-promotions-prototype.spec.ts',
  fullyParallel: false,
  workers: 1,
  reporter: 'line',
  use: {
    // Protótipos ficam fora de public/ para não irem ao deploy; abrimos direto do disco.
    baseURL: `${pathToFileURL(path.resolve('prototypes/combos-promotions')).href}/`,
    browserName: 'chromium',
    colorScheme: 'light',
    locale: 'pt-BR',
    screenshot: 'off',
    trace: 'off',
  },
});
