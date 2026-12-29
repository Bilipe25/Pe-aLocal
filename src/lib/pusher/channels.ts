export function privateStoreChannel(storeId: string) {
  return `private-store-${storeId}`;
}

/** Canal de uma pessoa só: avisa que o acesso dela mudou, sem dizer o quê. */
export function privateTeamAccessChannel(tenantId: string, userId: string) {
  return `private-team-access-${tenantId}.${userId}`;
}

export const TEAM_ACCESS_CHANGED_EVENT = 'access-changed';

/** Mesmo canal da pessoa: as entregas dela mudaram. */
export const COURIER_DELIVERIES_CHANGED_EVENT = 'deliveries-changed';

/** No canal da loja: um adicional acabou hoje ou voltou. */
export const CATALOG_STOCK_UPDATED_EVENT = 'catalog-stock-updated';

/** No canal da loja: algo mudou no sininho. Sem conteúdo, pois cozinha e garçom ouvem o mesmo canal. */
export const NOTIFICATIONS_CHANGED_EVENT = 'notifications-changed';

export function storeEventChannels(storeId: string, includeLegacyPublicChannel: boolean) {
  const privateChannel = privateStoreChannel(storeId);
  return includeLegacyPublicChannel ? [privateChannel, `store-${storeId}`] : privateChannel;
}
