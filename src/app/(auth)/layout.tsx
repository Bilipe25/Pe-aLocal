import Image from 'next/image';
import Link from 'next/link';

export const metadata = {
  title: 'Entrar',
};

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="auth-shell bg-surface-secondary min-h-dvh lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(28rem,0.82fr)]">
      <section className="lg:bg-garrafa-900 flex px-4 pt-6 sm:px-8 sm:pt-8 lg:min-h-dvh lg:flex-col lg:justify-between lg:p-12 lg:text-white xl:p-16">
        <Link
          href="/"
          aria-label="Ir para a página inicial do PedidoLocal"
          className="text-text-primary focus-visible:ring-brand-600 mx-auto flex min-h-11 w-fit items-center gap-2.5 rounded-md text-xl font-bold tracking-[-0.03em] focus-visible:ring-2 focus-visible:outline-none lg:mx-0 lg:text-white lg:focus-visible:ring-white/80"
        >
          <Image
            src="/pwa/pedidolocal-icon-v1-192.png"
            alt=""
            width={40}
            height={40}
            className="size-10 shrink-0 object-contain"
            priority
          />
          <span>
            Pedido<span className="text-brand-600 lg:text-brand-300">Local</span>
          </span>
        </Link>

        <div className="hidden max-w-xl lg:block">
          <p className="font-display text-[2.75rem] leading-[1.05] font-semibold tracking-[-0.015em] text-balance xl:text-[3.25rem]">
            Uma operação própria, simples de administrar.
          </p>
          <p className="mt-5 max-w-lg text-lg leading-8 text-pretty text-white/75">
            Centralize pedidos, catálogo e rotina da sua loja sem depender de marketplace.
          </p>
        </div>

        <p className="hidden text-sm text-white/55 lg:block">
          Comprar com facilidade. Vender com autonomia.
        </p>
      </section>

      <section className="flex items-start justify-center px-4 pt-6 pb-8 sm:px-8 sm:pt-10 sm:pb-12 lg:min-h-dvh lg:items-center lg:p-12">
        <div className="animate-rise w-full max-w-md">{children}</div>
      </section>
    </main>
  );
}
