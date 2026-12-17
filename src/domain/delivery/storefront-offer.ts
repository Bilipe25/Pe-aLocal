/**
 * Se a loja oferece entrega no cardápio e a menor taxa exibida, conforme o
 * modo de cobrança. Por região, só há entrega com alguma região ativa; nos
 * modos fixo e por km basta a entrega estar ligada.
 */
export function storefrontDeliveryOffer(
  settings:
    | {
        deliveryEnabled?: boolean | null;
        deliveryFeeMode?: 'ZONES' | 'FIXED' | 'DISTANCE' | null;
        deliveryFixedFee?: number | null;
        deliveryBaseFee?: number | null;
      }
    | null
    | undefined,
  zones: readonly { fee: number }[],
): { deliveryEnabled: boolean; minDeliveryFee: number | null } {
  if (!settings?.deliveryEnabled) return { deliveryEnabled: false, minDeliveryFee: null };
  const mode = settings.deliveryFeeMode ?? 'ZONES';
  if (mode === 'FIXED') {
    return { deliveryEnabled: true, minDeliveryFee: settings.deliveryFixedFee ?? 0 };
  }
  if (mode === 'DISTANCE') {
    return { deliveryEnabled: true, minDeliveryFee: settings.deliveryBaseFee ?? 0 };
  }
  return {
    deliveryEnabled: zones.length > 0,
    minDeliveryFee: zones.length > 0 ? Math.min(...zones.map((zone) => zone.fee)) : null,
  };
}
