import Link from 'next/link';
import './panel.css';
export function OfferTabs({ banners = false, count }: { banners?: boolean; count?: number }) {
  return (
    <nav className="bn-tabs" aria-label="Ofertas da loja">
      <Link aria-current={!banners ? 'page' : undefined} href="/dashboard/offers">
        Ofertas
      </Link>
      <Link aria-current={banners ? 'page' : undefined} href="/dashboard/offers?tab=banners">
        Banners {count != null && <span>{count}</span>}
      </Link>
    </nav>
  );
}
