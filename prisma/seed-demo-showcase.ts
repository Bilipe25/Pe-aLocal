import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { config as loadEnv } from 'dotenv';

import { ENVIRONMENT_DEPENDENT_FIELDS } from '../src/domain/entitlements/availability';
import { ENTITLEMENT_DEPENDENTS, STORE_PLANS } from '../src/domain/entitlements/plans';

// Aplica só a vitrine da loja demo (ponto da carne, adicionais e combo, e o
// plano Completo para a demonstração mostrar tudo), sem mexer em usuários. Mesmos IDs fixos do prisma/seed.ts: rodar de novo, ou rodar
// o seed completo depois, não duplica nada. Sem --apply, só mostra o plano.

loadEnv({ path: path.join(process.cwd(), '.env.local'), quiet: true });
const apply = process.argv.includes('--apply');
const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
if (!connectionString) throw new Error('DIRECT_URL ou DATABASE_URL ausente');
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

const BURGERS = [
  { id: '00000000-0000-0000-0002-000000000001', name: 'X-Burguer Clássico' },
  { id: '00000000-0000-0000-0002-000000000002', name: 'X-Bacon' },
  { id: '00000000-0000-0000-0002-000000000003', name: 'X-Salada' },
];
const GROUPS = [
  {
    key: 'a',
    title: 'Ponto da carne',
    description: 'Escolha como prefere o hambúrguer.',
    isRequired: true,
    isMultiple: false,
    minSelections: 1,
    maxSelections: 1,
    sortOrder: 0,
    options: [
      { name: 'Ao ponto', price: 0 },
      { name: 'Bem passado', price: 0 },
      { name: 'Mal passado', price: 0 },
    ],
  },
  {
    key: 'b',
    title: 'Turbine seu lanche',
    description: null,
    isRequired: false,
    isMultiple: true,
    minSelections: 0,
    maxSelections: 4,
    sortOrder: 2,
    options: [
      { name: 'Bacon extra', price: 400 },
      { name: 'Cheddar extra', price: 300 },
      { name: 'Cebola caramelizada', price: 300 },
      { name: 'Ovo', price: 250 },
    ],
  },
  {
    key: 'c',
    title: 'Complete seu lanche',
    description: 'Batata e refri saem mais em conta junto com o lanche.',
    isRequired: false,
    isMultiple: false,
    minSelections: 0,
    maxSelections: 1,
    sortOrder: 3,
    options: [
      { name: 'Batata frita + Coca-Cola 350ml', price: 1690 },
      { name: 'Batata frita', price: 1190 },
      { name: 'Coca-Cola 350ml', price: 590 },
    ],
  },
] as const;

async function main() {
  const store = await prisma.store.findFirst({
    where: { slug: 'burger-do-ze' },
    select: { id: true, tenantId: true, name: true },
  });
  if (!store) throw new Error('Loja burger-do-ze não encontrada');
  console.log(`Loja: ${store.name} (${store.id})`);

  // O combo precisa sair mais barato que comprar avulso, com os preços desta loja.
  const sides = await prisma.product.findMany({
    where: {
      storeId: store.id,
      tenantId: store.tenantId,
      archivedAt: null,
      name: { in: ['Batata Frita', 'Coca-Cola 350ml'] },
    },
    select: { name: true, basePrice: true },
  });
  const fries = sides.find((side) => side.name === 'Batata Frita')?.basePrice;
  const soda = sides.find((side) => side.name === 'Coca-Cola 350ml')?.basePrice;
  const comboPrices =
    fries && soda
      ? [Math.max(0, fries + soda - 210), Math.max(0, fries - 110), Math.max(0, soda - 100)]
      : null;
  console.log(
    comboPrices
      ? `Combo: ${comboPrices.join(' / ')} centavos (avulso: batata ${fries}, Coca ${soda})`
      : 'Batata ou Coca não encontradas: combo usa os preços padrão do seed',
  );

  for (const [index, burger] of BURGERS.entries()) {
    const product = await prisma.product.findFirst({
      where: { id: burger.id, storeId: store.id, tenantId: store.tenantId },
      select: {
        id: true,
        name: true,
        archivedAt: true,
        optionGroups: { where: { archivedAt: null }, select: { id: true, title: true } },
      },
    });
    if (!product) {
      console.log(`- ${burger.name}: produto com ID do seed não existe nesta loja, pulado`);
      continue;
    }
    console.log(
      `- ${product.name}: grupos atuais = ${product.optionGroups.map((g) => g.title).join(', ') || 'nenhum'}`,
    );
    for (const group of GROUPS) {
      if (group.key === 'b' && index === 0) continue;
      const groupId = `00000000-0000-0000-0003-0000000001${group.key}${index}`;
      const sameTitle = product.optionGroups.find(
        (g) => g.title.toLowerCase() === group.title.toLowerCase() && g.id !== groupId,
      );
      if (sameTitle) {
        console.log(`    "${group.title}": já existe grupo com esse nome, pulado`);
        continue;
      }
      const exists = await prisma.productOptionGroup.findUnique({ where: { id: groupId } });
      console.log(
        `    "${group.title}": ${exists ? 'já criado' : apply ? 'criando' : 'seria criado'}`,
      );
      if (!apply || exists) continue;
      await prisma.$transaction(async (tx) => {
        await tx.productOptionGroup.create({
          data: {
            id: groupId,
            productId: product.id,
            title: group.title,
            description: group.description,
            isRequired: group.isRequired,
            isMultiple: group.isMultiple,
            minSelections: group.minSelections,
            maxSelections: group.maxSelections,
            sortOrder: group.sortOrder,
          },
        });
        for (const [optionIndex, option] of group.options.entries()) {
          await tx.productOption.create({
            data: {
              id: `00000000-0000-0000-0004-00000001${group.key}${index}${optionIndex}0`,
              groupId,
              name: option.name,
              price:
                group.key === 'c' && comboPrices
                  ? (comboPrices[optionIndex] ?? option.price)
                  : option.price,
              sortOrder: optionIndex + 1,
            },
          });
        }
      });
    }
  }
  await applyCompletePlan(store);
  if (!apply) console.log('\nSimulação: nada foi gravado. Use --apply para gravar.');
}

/**
 * Deixa a demo exatamente no plano Completo (e não "Personalizado"). Os recursos
 * que dependem do ambiente (Pix automático e conta do cliente) ficam como estão:
 * este script não sabe se o ambiente remoto os entrega. Se um deles já está
 * ligado, o ambiente o entrega, então o que depende dele (fidelidade, clientes
 * que voltam, pedir de novo) segue o Completo. Desligado, fica tudo como está,
 * e o painel ignora esses campos ao reconhecer o plano.
 */
async function applyCompletePlan(store: { id: string; tenantId: string }) {
  const current = await prisma.storeEntitlement.findFirst({
    where: { storeId: store.id, tenantId: store.tenantId },
    select: {
      id: true,
      operationalSlaEnabledAt: true,
      onlinePaymentsEnabled: true,
      consumerIdentityEnabled: true,
    },
  });

  const keep = new Set<string>();
  const visit = (field: string, includeDependents: boolean) => {
    keep.add(field);
    if (!includeDependents) return;
    for (const dependent of ENTITLEMENT_DEPENDENTS[field as keyof typeof ENTITLEMENT_DEPENDENTS] ??
      []) {
      visit(dependent, true);
    }
  };
  for (const field of Object.values(ENVIRONMENT_DEPENDENT_FIELDS)) {
    const enabled = current?.[field as 'onlinePaymentsEnabled' | 'consumerIdentityEnabled'];
    visit(field, enabled !== true);
  }

  const complete = STORE_PLANS.COMPLETE.entitlement;
  const data = Object.fromEntries(
    Object.entries(complete).filter(([field]) => !keep.has(field)),
  ) as Partial<typeof complete>;

  console.log(
    `\nPlano: ${current ? 'atualizar' : 'criar'} recursos para Completo` +
      ` (sem mexer em ${[...keep].join(', ')})`,
  );
  if (!apply) return;
  const slaEnabledAt = current?.operationalSlaEnabledAt ?? new Date();
  if (current) {
    await prisma.storeEntitlement.update({
      where: { id: current.id },
      data: { ...data, operationalSlaEnabledAt: slaEnabledAt },
    });
  } else {
    await prisma.storeEntitlement.create({
      data: {
        tenantId: store.tenantId,
        storeId: store.id,
        ...complete,
        onlinePaymentsEnabled: false,
        consumerIdentityEnabled: false,
        consumerConvenienceV2Enabled: false,
        loyaltyEnabled: false,
        loyaltyAdvancedRewardsEnabled: false,
        customerRelationshipEnabled: false,
        operationalSlaEnabledAt: slaEnabledAt,
      },
    });
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
