'use client';
import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { useSelection } from './plan-selection';
import { MessageCircle } from 'lucide-react';
import Link from 'next/link';

import {
  DEMO_STORE_PATH,
  MARKETING_WHATSAPP_DISPLAY,
  WHATSAPP_DEFAULT_MESSAGE,
  whatsappLink,
} from '@/content/marketing';
import { MARKETING_SEGMENTS } from '@/content/segments';

import { Container } from './primitives';
import { BrandMark } from './site-header';

const linkClass =
  'text-papel/70 hover:text-papel inline-flex min-h-11 items-center underline-offset-4 hover:underline sm:min-h-9';

export function SiteFooter() {
  const { plan } = useSelection();
  return (
    <footer className="bg-tinta text-papel">
      <Container className="grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_1fr]">
        <div>
          <BrandMark tone="dark" />
          <p className="text-papel/70 mt-4 max-w-xs text-sm leading-6">
            Feito para quem movimenta o bairro.
          </p>
        </div>

        <nav aria-labelledby="footer-produto">
          <h2 id="footer-produto" className="text-sm font-semibold">
            Produto
          </h2>
          <ul className="mt-3 text-sm">
            <li>
              <Link href="/#precos" className={linkClass}>
                Recursos
              </Link>
            </li>
            <li>
              <Link href="/#precos" className={linkClass}>
                Preços
              </Link>
            </li>
            <li>
              <Link href="/#economia" className={linkClass}>
                Calculadora de economia
              </Link>
            </li>
            <li>
              <Link
                href={DEMO_STORE_PATH}
                className={linkClass}
                data-track="demo_click"
                data-track-location="rodape"
              >
                Loja de demonstração
              </Link>
            </li>
          </ul>
        </nav>

        <nav aria-labelledby="footer-lojista">
          <h2 id="footer-lojista" className="text-sm font-semibold">
            Para lojistas
          </h2>
          <ul className="mt-3 text-sm">
            <li>
              <Link
                href={'/comecar?plano=' + plan.slug}
                className={linkClass}
                data-track="cta_click"
                data-track-location="rodape"
              >
                Criar minha loja grátis
              </Link>
            </li>
            <li>
              <Link href="/login" className={linkClass}>
                Entrar no painel
              </Link>
            </li>
            <li>
              <Link href="/access-help" className={linkClass}>
                Ajuda para acessar
              </Link>
            </li>
            <li>
              <Link href="/#duvidas" className={linkClass}>
                Perguntas frequentes
              </Link>
            </li>
          </ul>
        </nav>

        <nav aria-labelledby="footer-segmentos">
          <h2 id="footer-segmentos" className="text-sm font-semibold">
            Para o seu negócio
          </h2>
          <ul className="mt-3 text-sm">
            {MARKETING_SEGMENTS.map((segment) => (
              <li key={segment.slug}>
                <Link href={`/para/${segment.slug}`} className={linkClass}>
                  {segment.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div>
          <h2 className="text-sm font-semibold">Contato</h2>
          <a
            href={whatsappLink(WHATSAPP_DEFAULT_MESSAGE)}
            data-track="whatsapp_click"
            data-track-location="rodape"
            target="_blank"
            rel="noopener noreferrer"
            className="text-papel hover:text-brand-300 mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-semibold"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            WhatsApp {MARKETING_WHATSAPP_DISPLAY}
            <span className="sr-only">(abre em nova aba)</span>
          </a>
        </div>
      </Container>
      <div className="border-t border-white/10">
        <Container className="text-papel/60 py-6 text-sm">
          © {new Date().getFullYear()} {MERCHANT_BRAND_NAME}. O balcão digital do bairro.
        </Container>
      </div>
    </footer>
  );
}

export function WhatsAppFloatingButton({ hideOnMobile = false }: { hideOnMobile?: boolean }) {
  return (
    <a
      href={whatsappLink(WHATSAPP_DEFAULT_MESSAGE)}
      data-track="whatsapp_click"
      data-track-location="flutuante"
      target="_blank"
      rel="noopener noreferrer"
      className={`fixed right-4 bottom-4 z-40 ${hideOnMobile ? 'hidden sm:inline-flex' : 'inline-flex'} h-14 w-14 items-center justify-center rounded-full bg-[#1f8f4e] text-white shadow-[0_12px_28px_-10px_rgb(0_0_0/0.45)] transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1f8f4e] motion-reduce:transition-none sm:right-6 sm:bottom-6`}
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      <MessageCircle className="h-7 w-7" aria-hidden="true" />
      <span className="sr-only">
        Falar com o {MERCHANT_BRAND_NAME} no WhatsApp (abre em nova aba)
      </span>
    </a>
  );
}
