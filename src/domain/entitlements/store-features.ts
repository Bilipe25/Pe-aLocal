import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';

export const STORE_FEATURE_DEFINITIONS = {
  loyalty: {
    key: 'loyalty',
    label: 'Fidelidade — Volte e ganhe',
    description: 'A cada alguns pedidos concluídos, o cliente recebe um desconto da loja.',
    entitlementField: 'loyaltyEnabled',
    implementationStatus: 'AVAILABLE',
  },
  loyaltyAdvancedRewards: {
    key: 'loyaltyAdvancedRewards',
    label: 'Fidelidade — Benefícios do seu jeito',
    description: 'Libera desconto percentual, produto grátis, validade e escolha no checkout.',
    entitlementField: 'loyaltyAdvancedRewardsEnabled',
    implementationStatus: 'AVAILABLE',
  },
  customerRelationship: {
    key: 'customerRelationship',
    label: 'Clientes que voltam',
    description: 'Mostra quem está sumindo e libera ações simples para trazer clientes de volta.',
    entitlementField: 'customerRelationshipEnabled',
    implementationStatus: 'AVAILABLE',
  },
  consumerConvenienceV2: {
    key: 'consumerConvenienceV2',
    label: 'Pedir de novo com 1 toque',
    description:
      'O cliente vê o pedido de sempre, guarda favoritos e repete a compra em qualquer aparelho.',
    entitlementField: 'consumerConvenienceV2Enabled',
    implementationStatus: 'AVAILABLE',
  },
  consumerIdentity: {
    key: 'consumerIdentity',
    label: 'Conta do cliente',
    description:
      'O cliente entra com um código, vê os pedidos em qualquer aparelho e guarda endereços e benefícios.',
    entitlementField: 'consumerIdentityEnabled',
    implementationStatus: 'AVAILABLE',
  },
  pos: {
    key: 'pos',
    label: 'Balcão (PDV)',
    description: `Permite que a equipe registre pedidos de entrega, retirada e salão diretamente pelo ${MERCHANT_BRAND_NAME}.`,
    entitlementField: 'posEnabled',
    implementationStatus: 'AVAILABLE',
  },
  dineInQr: {
    key: 'dineInQr',
    label: 'Salão: mesas e pedido por QR Code',
    description:
      'Cadastro de mesas, pedidos do cliente pelo QR Code da mesa e pedidos de mesa lançados no PDV.',
    entitlementField: 'dineInQrEnabled',
    implementationStatus: 'AVAILABLE',
  },
  onlinePayments: {
    key: 'onlinePayments',
    label: 'Pagamento online',
    description: 'Pix com confirmação automática pela conta Mercado Pago da loja.',
    entitlementField: 'onlinePaymentsEnabled',
    implementationStatus: 'AVAILABLE',
  },
  operationalSla: {
    key: 'operationalSla',
    label: 'Alerta de pedido esquecido',
    description: 'Avisa de novo, com destaque, quando um pedido está demorando para ser aceito.',
    entitlementField: 'operationalSlaEnabled',
    implementationStatus: 'AVAILABLE',
  },
  kds: {
    key: 'kds',
    label: 'Tela da cozinha',
    description: 'Organiza o preparo da cozinha em tempo real, do aceite ao pedido pronto.',
    entitlementField: 'kdsEnabled',
    implementationStatus: 'AVAILABLE',
  },
  advancedReports: {
    key: 'advancedReports',
    label: 'Relatórios avançados',
    description: 'Indicadores comerciais e operacionais aprofundados.',
    entitlementField: 'advancedReportsEnabled',
    implementationStatus: 'AVAILABLE',
  },
  combosPromotions: {
    key: 'combosPromotions',
    label: 'Combos e promoções',
    description: 'Crie combos com preço especial e promoções simples para produtos.',
    entitlementField: 'combosPromotionsEnabled',
    implementationStatus: 'AVAILABLE',
  },
  orderPrinting: {
    key: 'orderPrinting',
    label: 'Impressão automática',
    description: 'A comanda sai sozinha na impressora quando a loja aceita o pedido.',
    entitlementField: 'orderPrintingEnabled',
    implementationStatus: 'AVAILABLE',
  },
} as const;

export type StoreFeatureKey = keyof typeof STORE_FEATURE_DEFINITIONS;
export type StoreFeatureDefinition = (typeof STORE_FEATURE_DEFINITIONS)[StoreFeatureKey];
export type StoreFeatureEntitlementField = StoreFeatureDefinition['entitlementField'];

type EntitlementFlags = Partial<Record<StoreFeatureEntitlementField, boolean>>;

export function isStoreFeatureEntitled(
  entitlement: EntitlementFlags,
  feature: StoreFeatureKey,
): boolean {
  return entitlement[STORE_FEATURE_DEFINITIONS[feature].entitlementField] === true;
}

/**
 * A lista de Clientes sai dos pedidos, então não depende da conta do cliente:
 * entra com os relatórios avançados (plano Profissional) ou com a conta.
 */
export function isCustomerListIncluded(entitlement: EntitlementFlags): boolean {
  return (
    isStoreFeatureAvailable(entitlement, 'advancedReports') ||
    isStoreFeatureAvailable(entitlement, 'consumerIdentity')
  );
}

export function isStoreFeatureAvailable(
  entitlement: EntitlementFlags,
  feature: StoreFeatureKey,
): boolean {
  const definition = STORE_FEATURE_DEFINITIONS[feature];
  return (
    definition.implementationStatus === 'AVAILABLE' && isStoreFeatureEntitled(entitlement, feature)
  );
}
