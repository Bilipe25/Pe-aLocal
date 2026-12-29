import 'server-only';

// A compatibilidade do banco é independente da liberação da vitrine.
export function previewMenuEnabled() {
  if (!menuBannerSchemaReady() || process.env.MENU_BANNERS_PREVIEW !== 'true') return false;
  const env = String(process.env.APP_ENV ?? '');
  if (env === 'staging') return true;
  return (
    (!env || env === 'development' || env === 'test') &&
    (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test')
  );
}
export function menuBannerSchemaReady() {
  return process.env.MENU_BANNERS_SCHEMA_READY === 'true';
}

export function legacyBannerFilter() {
  return menuBannerSchemaReady() ? { kind: null } : {};
}
