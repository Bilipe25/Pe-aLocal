import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { StorePurchaseHeader } from '@/components/storefront/store-purchase-header';
import { formatPhone, normalizePhone } from '@/lib/brazil';
import { getPublicStoreBySlug } from '@/server/queries/public-store';

export const metadata: Metadata = {
  title: 'Privacidade',
  robots: { index: false, follow: false },
};

export default async function StorePrivacyPage({
  params,
}: {
  params: Promise<{ storeSlug: string }>;
}) {
  const { storeSlug } = await params;
  const store = await getPublicStoreBySlug(storeSlug);
  if (!store) notFound();
  const whatsapp = store.whatsapp ? normalizePhone(store.whatsapp) : null;
  const phone = store.phone ? normalizePhone(store.phone) : null;

  return (
    <div className="storefront-page-bottom-safe">
      <StorePurchaseHeader
        backHref={`/${store.slug}/mais`}
        backLabel="Voltar para a loja"
        title="Privacidade"
        storeName={store.name}
        logoImageUrl={store.customization?.assets?.logo?.url ?? store.logoUrl}
        logoImageAssetId={store.customization?.assets?.logo?.id ?? null}
      />
      <main className="storefront-orders-main mx-auto max-w-prose space-y-6 text-sm">
        <section>
          <h1 className="text-2xl font-bold">Seus dados em {store.name}</h1>
          <p className="text-text-secondary mt-2">
            Usamos seu nome, telefone e endereço só para preparar e entregar seus pedidos. A opção
            “Lembrar meus dados neste celular” já vem ligada ao finalizar o pedido: com ela, eles
            ficam guardados para você não precisar digitar de novo. Se não quiser, é só desligar
            antes de enviar.
          </p>
        </section>
        <section>
          <h2 className="font-bold">O que fica guardado</h2>
          <ul className="text-text-secondary mt-2 list-disc space-y-1 pl-5">
            <li>Nome e telefone usados nos pedidos.</li>
            <li>Endereços de entrega dos pedidos feitos com essa opção ligada.</li>
            <li>
              Neste celular: nome, telefone e o último endereço, por 90 dias depois do último
              pedido. Quem usar o mesmo celular pode ver esses dados. Para apagá-los, toque em
              “Esquecer” ao finalizar um pedido.
            </li>
            <li>Os pedidos, porque a loja precisa deles para o caixa e as notas.</li>
            <li>Se você criar conta: o e-mail de acesso, favoritos e preferências.</li>
          </ul>
        </section>
        <section>
          <h2 className="font-bold">Como apagar</h2>
          <p className="text-text-secondary mt-2">
            Se você tem conta, entre em{' '}
            <Link
              className="text-brand-700 font-semibold underline"
              href={`/${store.slug}/account`}
            >
              Minha conta
            </Link>{' '}
            e toque em “Excluir minha conta”. Para apagar nome, telefone e endereços guardados pela
            loja, fale com {store.name}: a loja remove seus dados e mantém só o pedido, sem
            informações pessoais.
          </p>
          {whatsapp || phone ? (
            <ul className="mt-3 space-y-2">
              {whatsapp ? (
                <li>
                  <a
                    className="text-brand-700 font-semibold underline"
                    href={`https://wa.me/${whatsapp}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    WhatsApp: {formatPhone(store.whatsapp ?? '')}
                  </a>
                </li>
              ) : null}
              {phone ? (
                <li>
                  <a className="text-brand-700 font-semibold underline" href={`tel:+${phone}`}>
                    Telefone: {formatPhone(store.phone ?? '')}
                  </a>
                </li>
              ) : null}
            </ul>
          ) : null}
        </section>
      </main>
    </div>
  );
}
