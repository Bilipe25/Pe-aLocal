import { describe, expect, it } from 'vitest';

import { findMarketingPlan } from '@/content/marketing';
import { MARKETING_SEGMENTS, findMarketingSegment } from '@/content/segments';
import { isReservedSlug } from '@/lib/reserved-slugs';

describe('páginas por segmento', () => {
  it('tem slugs únicos e válidos para URL', () => {
    const slugs = MARKETING_SEGMENTS.map((segment) => segment.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  });

  it('reserva /para para nenhuma loja capturar as páginas', () => {
    expect(isReservedSlug('para')).toBe(true);
  });

  it('aponta só para planos que existem e cabem no limite de SEO', () => {
    for (const segment of MARKETING_SEGMENTS) {
      expect(findMarketingPlan(segment.recommendedPlan), segment.slug).not.toBeNull();
      for (const item of segment.highlights) {
        expect(findMarketingPlan(item.plan), item.title).not.toBeNull();
      }
      expect(segment.title.length, segment.slug).toBeLessThanOrEqual(70);
      expect(segment.description.length, segment.slug).toBeLessThanOrEqual(160);
      expect(segment.faq.length).toBeGreaterThan(0);
    }
  });

  it('não promete preço automático de meio a meio', () => {
    expect(JSON.stringify(MARKETING_SEGMENTS)).not.toMatch(/meio a meio/i);
  });

  it('encontra segmento pelo slug', () => {
    expect(findMarketingSegment('pizzaria')?.name).toBe('Pizzaria');
    expect(findMarketingSegment('inexistente')).toBeNull();
  });
});
