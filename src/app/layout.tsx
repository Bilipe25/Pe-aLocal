import type { Metadata, Viewport } from 'next';
import { Bricolage_Grotesque, Inter, Newsreader, Schibsted_Grotesk } from 'next/font/google';
import { Toaster } from 'sonner';
import { NavigationProgress } from '@/components/navigation/navigation-progress';
import { ServiceWorkerRegistration } from '@/components/pwa/service-worker-registration';
import './globals.css';

// Interface da plataforma (painel, PDV, cozinha, login e marketing).
const schibsted = Schibsted_Grotesk({
  subsets: ['latin'],
  variable: '--font-schibsted',
  display: 'swap',
});

// Títulos de página, nome da loja e marketing.
const newsreader = Newsreader({
  subsets: ['latin'],
  variable: '--font-newsreader',
  axes: ['opsz'],
  display: 'swap',
});

// Inter e Bricolage continuam disponíveis para o tema de cada loja na vitrine.
const bricolage = Bricolage_Grotesque({
  subsets: ['latin'],
  variable: '--font-bricolage',
  weight: ['700'],
  display: 'swap',
  preload: false,
});

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
  preload: false,
});

export const metadata: Metadata = {
  title: {
    default: 'PedidoLocal | Cardápio digital e pedidos sem comissão',
    template: '%s | PedidoLocal',
  },
  description:
    'Cardápio digital e pedidos pelo celular para restaurantes, com Pix e sem comissão por pedido.',
  keywords: [
    'cardápio digital',
    'sistema de pedidos para delivery',
    'delivery sem comissão',
    'cardápio digital com Pix',
    'cardápio QR code mesa',
    'pedido online para restaurante',
  ],
  authors: [{ name: 'PedidoLocal' }],
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/pwa/pedidolocal-icon-v1-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/pwa/pedidolocal-icon-v1-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/pwa/apple-touch-icon-v1-180.png', sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: {
    capable: true,
    title: 'PedidoLocal',
    statusBarStyle: 'default',
  },
  openGraph: {
    type: 'website',
    locale: 'pt_BR',
    siteName: 'PedidoLocal',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#D9480F',
  colorScheme: 'light',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      className={`${schibsted.variable} ${newsreader.variable} ${bricolage.variable} ${inter.variable}`}
    >
      <body className="bg-papel font-body text-tinta min-h-screen antialiased">
        <NavigationProgress />
        {children}
        <ServiceWorkerRegistration />
        <Toaster
          position="top-right"
          closeButton
          toastOptions={{
            duration: 4000,
            classNames: {
              toast: 'pl-toast',
              title: 'pl-toast-title',
              description: 'pl-toast-description',
              success: 'pl-toast-success',
              error: 'pl-toast-error',
              warning: 'pl-toast-warning',
              info: 'pl-toast-info',
            },
          }}
        />
      </body>
    </html>
  );
}
