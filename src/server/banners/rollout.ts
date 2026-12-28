import 'server-only';

// Só ativar após a instalação autorizada do esquema. A vitrine nova permanece desconectada.
export function menuBannerSchemaReady() {
  return process.env.MENU_BANNERS_SCHEMA_READY === 'true';
}

export function legacyBannerFilter() {
  return menuBannerSchemaReady() ? { kind: null } : {};
}
