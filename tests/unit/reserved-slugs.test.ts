import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { isReservedSlug, RESERVED_SLUGS } from '@/lib/reserved-slugs';
import { isValidSlug } from '@/lib/utils';
import { slugSchema } from '@/schemas/store';

function topLevelAppRoutes() {
  const appDir = path.resolve('src/app');
  return (
    fs
      .readdirSync(appDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      // Grupos "(x)" não aparecem na URL; "[x]" é o próprio slug da loja.
      .filter((name) => !name.startsWith('(') && !name.startsWith('[') && !name.startsWith('_'))
  );
}

describe('slugs reservados', () => {
  it('cobre toda rota de primeiro nível da aplicação, inclusive as de dentro dos grupos', () => {
    const groups = fs
      .readdirSync(path.resolve('src/app'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith('('))
      .flatMap((group) =>
        fs
          .readdirSync(path.resolve('src/app', group.name), { withFileTypes: true })
          .filter((entry) => entry.isDirectory() && !entry.name.startsWith('['))
          .map((entry) => entry.name),
      );

    for (const route of [...topLevelAppRoutes(), ...groups]) {
      expect(RESERVED_SLUGS.has(route), `rota /${route} precisa estar reservada`).toBe(true);
    }
  });

  it('cobre todo arquivo e pasta servido na raiz por public/', () => {
    for (const name of fs.readdirSync(path.resolve('public'))) {
      if (name.startsWith('_')) continue; // _headers é configuração, não é servido
      if (name.includes('.')) continue; // slug não aceita ponto, então não colide
      expect(RESERVED_SLUGS.has(name), `/${name} precisa estar reservado`).toBe(true);
    }
  });

  it.each(['offline', 'auth', 'access-pending', 'forgot-password', 'pwa', 'Offline'])(
    'o formulário e a validação recusam "%s"',
    (slug) => {
      expect(isReservedSlug(slug)).toBe(true);
      expect(isValidSlug(slug.toLowerCase())).toBe(false);
      expect(slugSchema.safeParse(slug.toLowerCase()).success).toBe(false);
    },
  );

  it('aceita um slug comum de loja', () => {
    expect(isValidSlug('burger-do-ze')).toBe(true);
    expect(slugSchema.safeParse('burger-do-ze').success).toBe(true);
  });
});
