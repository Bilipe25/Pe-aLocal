import { unstable_readConfig } from 'wrangler';

/**
 * Imprime o APP_URL que o wrangler.jsonc define para o ambiente publicado, para o build
 * usar o mesmo endereço que o Worker usa no ar.
 *
 * Uso: node tools/deploy-app-url.mjs staging
 */
const environment = process.argv[2];
if (!['staging', 'production'].includes(environment)) {
  throw new Error('Informe o ambiente: staging ou production.');
}

const { vars } = unstable_readConfig({ config: 'wrangler.jsonc', env: environment });
const url = new URL(String(vars.APP_URL));
if (url.protocol !== 'https:' || url.hostname === 'localhost') {
  throw new Error(`APP_URL de ${environment} precisa ser um endereço https público.`);
}
process.stdout.write(url.origin);
