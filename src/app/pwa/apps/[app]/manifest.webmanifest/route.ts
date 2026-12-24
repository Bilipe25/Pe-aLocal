import {
  buildMerchantSiteManifest,
  buildPanelManifest,
  isPanelApp,
  PANEL_APPS,
} from '@/lib/pwa/manifest';

interface RouteContext {
  params: Promise<{ app: string }>;
}

export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return ['site', ...Object.keys(PANEL_APPS)].map((app) => ({ app }));
}

/** Manifesto público de cada app da equipe (sem dados da conta). */
export async function GET(_request: Request, { params }: RouteContext): Promise<Response> {
  const { app } = await params;
  if (app !== 'site' && !isPanelApp(app)) {
    return Response.json({ error: 'App não encontrado.' }, { status: 404 });
  }

  return new Response(
    JSON.stringify(app === 'site' ? buildMerchantSiteManifest() : buildPanelManifest(app)),
    {
      headers: {
        'Cache-Control': 'public, max-age=0, s-maxage=3600, must-revalidate',
        'Content-Type': 'application/manifest+json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      },
    },
  );
}
