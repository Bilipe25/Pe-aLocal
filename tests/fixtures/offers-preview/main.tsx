import { createRoot } from 'react-dom/client';
import { StorefrontOffers } from '@/components/storefront/storefront-offers';
import { ProductCard } from '@/components/storefront/product-card';
import { OfferEligibilityNotices } from '@/components/storefront/offer-eligibility-notices';
import { createDefaultCustomization } from '@/features/customization/domain';
import { getStorefrontThemeStyle } from '@/features/customization/theme';
import { useCartStore } from '@/stores/cart-store';
import { fixedOffer, flexibleOffer } from '../storefront-offers';
import '@/app/globals.css';

useCartStore.getState().setStore('offers-preview', 'offers-preview');
const product = fixedOffer.components[0].product;
const config = createDefaultCustomization();
const individualFixed = {
  ...fixedOffer,
  components: fixedOffer.components.map((component, index) => ({
    ...component,
    quantity: index === 0 ? 2 : 1,
  })),
};
const individualFlexible = {
  ...flexibleOffer,
  groups: flexibleOffer.groups.map((group, index) => ({ ...group, quantity: index === 0 ? 2 : 1 })),
};

createRoot(document.getElementById('root')!).render(
  <div className="storefront-theme" style={getStorefrontThemeStyle(config)}>
    <header className="storefront-catalog">
      <h1>Validação isolada de ofertas</h1>
      <p>Dados de teste. Nenhum pedido é enviado.</p>
    </header>
    <StorefrontOffers
      offers={[individualFixed, individualFlexible, {kind:'AUTOMATIC',technicalKind:'BOGO',id:'bogo',version:1,name:'Mais um lanche para dividir',description:'Oferta de teste.',benefitLabel:'Compre 1 e ganhe 1',product,imageUrl:null,imageAssetId:null,conditions:['Adicione 2 unidades à sacola.','Até 2 aplicações por pedido.']}]}
      storeOpen
      onProductClick={() => {}}
    />
    <main className="storefront-catalog">
      <OfferEligibilityNotices
        storeSlug="offers-preview"
        notices={[
          {
            offerId: 'identity-preview',
            name: 'Benefício da semana',
            code: 'IDENTITY_REQUIRED',
            message: 'Confirme seu acesso para usar esta oferta limitada por pessoa.',
          },
        ]}
      />
      <h2 className="storefront-section-title">Hambúrgueres</h2>
      <ProductCard {...product} promotionalPrice={2000} showImage showBadges onClick={() => {}} />
    </main>
  </div>,
);
