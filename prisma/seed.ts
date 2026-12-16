import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { config as loadEnv } from 'dotenv';

// =============================================================================
// Seed — PedidoLocal
// =============================================================================

loadEnv({ path: path.join(process.cwd(), '.env.local'), quiet: true });

const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DIRECT_URL ou DATABASE_URL deve estar definida no .env.local');
}

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} deve estar definida para executar o seed`);
  return value;
}

const supabase = createSupabaseClient(
  requiredEnv('NEXT_PUBLIC_SUPABASE_URL'),
  requiredEnv('SUPABASE_SECRET_KEY'),
  { auth: { autoRefreshToken: false, persistSession: false } },
);

async function ensureAuthUser(email: string, password: string) {
  const created = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (created.data.user) return created.data.user;

  const listed = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const existing = listed.data.users.find(
    (user) => user.email?.toLowerCase() === email.toLowerCase(),
  );
  if (existing) return existing;

  throw created.error ?? listed.error ?? new Error(`Falha ao criar ${email} no Supabase Auth`);
}

async function main() {
  const appEnvironment = (
    process.env.APP_ENV ??
    process.env.NODE_ENV ??
    'development'
  ).toLowerCase();
  if (!['development', 'staging', 'test', 'seed'].includes(appEnvironment)) {
    throw new Error(`O seed de demonstração não pode ser executado em ${appEnvironment}.`);
  }

  console.log('🌱 Iniciando seed...\n');

  // 1. Super Admin — bootstrap explícito, nunca usado pela autorização em runtime.
  const superAdminEmail = requiredEnv('SEED_SUPER_ADMIN_EMAIL').toLowerCase().trim();
  if (!superAdminEmail.includes('@')) {
    throw new Error('SEED_SUPER_ADMIN_EMAIL deve conter um e-mail válido.');
  }

  const existingSuperAdmin = await prisma.user.findUnique({
    where: { email: superAdminEmail },
    select: { id: true, _count: { select: { tenantMembers: true } } },
  });
  if (existingSuperAdmin && existingSuperAdmin._count.tenantMembers > 0) {
    throw new Error('O perfil destinado a SUPER_ADMIN possui tenant membership.');
  }

  const superAdminPassword = requiredEnv('SEED_SUPER_ADMIN_PASSWORD');
  const superAdminAuth = await ensureAuthUser(superAdminEmail, superAdminPassword);

  const superAdmin = await prisma.user.upsert({
    where: { email: superAdminEmail },
    update: {
      authUserId: superAdminAuth.id,
      passwordHash: null,
      platformRole: 'SUPER_ADMIN',
    },
    create: {
      email: superAdminEmail,
      name: process.env.SEED_SUPER_ADMIN_NAME?.trim() || 'Administrador da plataforma',
      authUserId: superAdminAuth.id,
      platformRole: 'SUPER_ADMIN',
      isActive: true,
      emailVerified: true,
    },
  });

  const superAdminMemberships = await prisma.tenantMember.count({
    where: { userId: superAdmin.id },
  });
  if (superAdminMemberships > 0) {
    throw new Error('O SUPER_ADMIN não pode possuir tenant membership.');
  }
  console.log(`✅ Super Admin: ${superAdmin.email}`);

  // 2. Tenant
  const tenant = await prisma.tenant.upsert({
    where: { id: '00000000-0000-0000-0000-000000000001' },
    update: {},
    create: {
      id: '00000000-0000-0000-0000-000000000001',
      name: 'Burger do Zé',
      document: '12.345.678/0001-90',
      status: 'ACTIVE',
    },
  });
  console.log(`✅ Tenant: ${tenant.name}`);

  // 3. Owner
  const ownerEmail = process.env.SEED_OWNER_EMAIL ?? 'dono@demo.com';
  const ownerPassword = requiredEnv('SEED_OWNER_PASSWORD');
  const ownerAuth = await ensureAuthUser(ownerEmail, ownerPassword);

  const owner = await prisma.user.upsert({
    where: { email: ownerEmail },
    update: { authUserId: ownerAuth.id, passwordHash: null, platformRole: 'USER' },
    create: {
      email: ownerEmail,
      name: 'Zé da Lanchonete',
      authUserId: ownerAuth.id,
      platformRole: 'USER',
      isActive: true,
      emailVerified: true,
    },
  });

  await prisma.tenantMember.upsert({
    where: { tenantId_userId: { tenantId: tenant.id, userId: owner.id } },
    update: {},
    create: { tenantId: tenant.id, userId: owner.id, role: 'OWNER' },
  });
  console.log(`✅ Owner: ${owner.email}`);

  // 4. Manager
  const teamPassword = requiredEnv('SEED_TEAM_PASSWORD');
  const managerAuth = await ensureAuthUser('gerente@demo.com', teamPassword);
  const manager = await prisma.user.upsert({
    where: { email: 'gerente@demo.com' },
    update: { authUserId: managerAuth.id, passwordHash: null, platformRole: 'USER' },
    create: {
      email: 'gerente@demo.com',
      name: 'Maria Gerente',
      authUserId: managerAuth.id,
      platformRole: 'USER',
      isActive: true,
    },
  });

  await prisma.tenantMember.upsert({
    where: { tenantId_userId: { tenantId: tenant.id, userId: manager.id } },
    update: {},
    create: { tenantId: tenant.id, userId: manager.id, role: 'MANAGER' },
  });
  console.log(`✅ Manager: ${manager.email}`);

  // 5. Attendant
  const attendantAuth = await ensureAuthUser('atendente@demo.com', teamPassword);
  const attendant = await prisma.user.upsert({
    where: { email: 'atendente@demo.com' },
    update: { authUserId: attendantAuth.id, passwordHash: null, platformRole: 'USER' },
    create: {
      email: 'atendente@demo.com',
      name: 'João Atendente',
      authUserId: attendantAuth.id,
      platformRole: 'USER',
      isActive: true,
    },
  });

  await prisma.tenantMember.upsert({
    where: { tenantId_userId: { tenantId: tenant.id, userId: attendant.id } },
    update: {},
    create: { tenantId: tenant.id, userId: attendant.id, role: 'ATTENDANT' },
  });
  console.log(`✅ Attendant: ${attendant.email}`);

  // 6. Store
  const store = await prisma.store.upsert({
    where: { slug: 'burger-do-ze' },
    update: {
      phone: '5511999999999',
    },
    create: {
      tenantId: tenant.id,
      name: 'Burger do Zé',
      slug: 'burger-do-ze',
      description: 'Os melhores hambúrgueres artesanais da cidade.',
      phone: '5511999999999',
      status: 'OPEN',
      isActive: true,
    },
  });

  await prisma.storeSettings.upsert({
    where: { storeId: store.id },
    update: {
      showFullAddressInStoreInfo: true,
      showRecentPurchasesSection: true,
      showFeaturedProductsSection: true,
    },
    create: {
      storeId: store.id,
      minOrderValue: 2000,
      estimatedTime: '30-50 min',
      deliveryEnabled: true,
      pickupEnabled: true,
      showFullAddressInStoreInfo: true,
      showRecentPurchasesSection: true,
      showFeaturedProductsSection: true,
      pixKeyType: 'PHONE',
      pixKey: '(11) 99999-9999',
      pixRecipient: 'José da Silva',
    },
  });

  await prisma.storeAddress.upsert({
    where: { storeId: store.id },
    update: {},
    create: {
      storeId: store.id,
      street: 'Rua das Flores',
      number: '123',
      neighborhood: 'Centro',
      city: 'São Paulo',
      state: 'SP',
      zipCode: '01001-000',
    },
  });
  console.log(`✅ Store: ${store.name} (/${store.slug})`);

  // 7. Opening Hours
  const days = [
    { day: 'MONDAY' as const, open: '11:00', close: '23:00' },
    { day: 'TUESDAY' as const, open: '11:00', close: '23:00' },
    { day: 'WEDNESDAY' as const, open: '11:00', close: '23:00' },
    { day: 'THURSDAY' as const, open: '11:00', close: '23:00' },
    { day: 'FRIDAY' as const, open: '11:00', close: '00:00' },
    { day: 'SATURDAY' as const, open: '11:00', close: '00:00' },
    { day: 'SUNDAY' as const, open: '16:00', close: '22:00' },
  ];

  for (const d of days) {
    await prisma.openingHour.upsert({
      where: { storeId_dayOfWeek: { storeId: store.id, dayOfWeek: d.day } },
      update: {},
      create: { storeId: store.id, dayOfWeek: d.day, openTime: d.open, closeTime: d.close },
    });
  }
  console.log('✅ Horários configurados');

  // 8. Categories
  const catBurger = await prisma.category.upsert({
    where: { id: '00000000-0000-0000-0001-000000000001' },
    update: {},
    create: {
      id: '00000000-0000-0000-0001-000000000001',
      tenantId: tenant.id,
      storeId: store.id,
      name: 'Hambúrgueres',
      sortOrder: 1,
    },
  });

  const catPorcoes = await prisma.category.upsert({
    where: { id: '00000000-0000-0000-0001-000000000002' },
    update: {},
    create: {
      id: '00000000-0000-0000-0001-000000000002',
      tenantId: tenant.id,
      storeId: store.id,
      name: 'Porções',
      sortOrder: 2,
    },
  });

  const catBebidas = await prisma.category.upsert({
    where: { id: '00000000-0000-0000-0001-000000000003' },
    update: {},
    create: {
      id: '00000000-0000-0000-0001-000000000003',
      tenantId: tenant.id,
      storeId: store.id,
      name: 'Bebidas',
      sortOrder: 3,
    },
  });
  console.log('✅ 3 categorias criadas');

  // 9. Products (basePrice = centavos, storeId obrigatório)
  const xBurguer = await prisma.product.upsert({
    where: { id: '00000000-0000-0000-0002-000000000001' },
    update: {},
    create: {
      id: '00000000-0000-0000-0002-000000000001',
      tenantId: tenant.id,
      storeId: store.id,
      categoryId: catBurger.id,
      name: 'X-Burguer Clássico',
      description: 'Hambúrguer 180g, queijo cheddar, alface, tomate e molho especial.',
      basePrice: 2490,
      sortOrder: 1,
    },
  });

  await prisma.product.upsert({
    where: { id: '00000000-0000-0000-0002-000000000002' },
    update: {},
    create: {
      id: '00000000-0000-0000-0002-000000000002',
      tenantId: tenant.id,
      storeId: store.id,
      categoryId: catBurger.id,
      name: 'X-Bacon',
      description: 'Hambúrguer 180g, bacon crocante, queijo prato e molho barbecue.',
      basePrice: 2990,
      sortOrder: 2,
    },
  });

  await prisma.product.upsert({
    where: { id: '00000000-0000-0000-0002-000000000003' },
    update: {},
    create: {
      id: '00000000-0000-0000-0002-000000000003',
      tenantId: tenant.id,
      storeId: store.id,
      categoryId: catBurger.id,
      name: 'X-Salada',
      description: 'Hambúrguer 180g, queijo mussarela, alface, tomate, milho e ervilha.',
      basePrice: 2290,
      sortOrder: 3,
    },
  });

  await prisma.product.upsert({
    where: { id: '00000000-0000-0000-0002-000000000004' },
    update: {},
    create: {
      id: '00000000-0000-0000-0002-000000000004',
      tenantId: tenant.id,
      storeId: store.id,
      categoryId: catPorcoes.id,
      name: 'Batata Frita',
      description: 'Porção de batata frita crocante com sal e orégano.',
      basePrice: 1590,
      sortOrder: 1,
    },
  });

  await prisma.product.upsert({
    where: { id: '00000000-0000-0000-0002-000000000005' },
    update: {},
    create: {
      id: '00000000-0000-0000-0002-000000000005',
      tenantId: tenant.id,
      storeId: store.id,
      categoryId: catBebidas.id,
      name: 'Coca-Cola 350ml',
      description: 'Coca-Cola lata 350ml gelada.',
      basePrice: 690,
      sortOrder: 1,
    },
  });

  await prisma.product.upsert({
    where: { id: '00000000-0000-0000-0002-000000000006' },
    update: {},
    create: {
      id: '00000000-0000-0000-0002-000000000006',
      tenantId: tenant.id,
      storeId: store.id,
      categoryId: catBebidas.id,
      name: 'Suco Natural 500ml',
      description: 'Suco natural de laranja ou limão.',
      basePrice: 890,
      sortOrder: 2,
    },
  });
  console.log('✅ 6 produtos criados');

  // 10. Option Group + Options (use schema field names: title, minSelections, maxSelections, price)
  const adicionaisGroup = await prisma.productOptionGroup.upsert({
    where: { id: '00000000-0000-0000-0003-000000000001' },
    update: {},
    create: {
      id: '00000000-0000-0000-0003-000000000001',
      productId: xBurguer.id,
      title: 'Adicionais',
      minSelections: 0,
      maxSelections: 5,
      isMultiple: true,
      sortOrder: 1,
    },
  });

  await prisma.productOption.upsert({
    where: { id: '00000000-0000-0000-0004-000000000001' },
    update: {},
    create: {
      id: '00000000-0000-0000-0004-000000000001',
      groupId: adicionaisGroup.id,
      name: 'Bacon extra',
      price: 400,
      sortOrder: 1,
    },
  });

  await prisma.productOption.upsert({
    where: { id: '00000000-0000-0000-0004-000000000002' },
    update: {},
    create: {
      id: '00000000-0000-0000-0004-000000000002',
      groupId: adicionaisGroup.id,
      name: 'Queijo extra',
      price: 300,
      sortOrder: 2,
    },
  });

  await prisma.productOption.upsert({
    where: { id: '00000000-0000-0000-0004-000000000003' },
    update: {},
    create: {
      id: '00000000-0000-0000-0004-000000000003',
      groupId: adicionaisGroup.id,
      name: 'Ovo',
      price: 250,
      sortOrder: 3,
    },
  });
  console.log('✅ Adicionais criados');

  // 10b. Vitrine comercial: a demo mostra o que o cardápio sabe fazer.
  // Ponto da carne (obrigatório), adicionais e "complete seu lanche" em todos
  // os hambúrgueres. IDs fixos: rodar o seed de novo não duplica nada.
  const burgerIds = [
    '00000000-0000-0000-0002-000000000001',
    '00000000-0000-0000-0002-000000000002',
    '00000000-0000-0000-0002-000000000003',
  ];
  const showcaseGroups = [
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

  for (const [burgerIndex, productId] of burgerIds.entries()) {
    for (const group of showcaseGroups) {
      // O X-Burguer já tem "Adicionais" (grupo 1); não repete a mesma ideia.
      if (group.key === 'b' && productId === xBurguer.id) continue;
      const groupId = `00000000-0000-0000-0003-0000000001${group.key}${burgerIndex}`;
      await prisma.productOptionGroup.upsert({
        where: { id: groupId },
        update: {},
        create: {
          id: groupId,
          productId,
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
        const optionId = `00000000-0000-0000-0004-00000001${group.key}${burgerIndex}${optionIndex}0`;
        await prisma.productOption.upsert({
          where: { id: optionId },
          update: {},
          create: {
            id: optionId,
            groupId,
            name: option.name,
            price: option.price,
            sortOrder: optionIndex + 1,
          },
        });
      }
    }
  }
  console.log('✅ Ponto da carne, adicionais e combos da vitrine criados');

  // 11. Delivery Zones (field: fee, estimatedTime)
  const centroZone = await prisma.deliveryZone.upsert({
    where: { id: '00000000-0000-0000-0005-000000000001' },
    update: {
      tenantId: tenant.id,
      storeId: store.id,
      name: 'Centro (até 3km)',
      fee: 500,
      estimatedTime: '25-35 min',
      sortOrder: 1,
      isActive: true,
    },
    create: {
      id: '00000000-0000-0000-0005-000000000001',
      tenantId: tenant.id,
      storeId: store.id,
      name: 'Centro (até 3km)',
      fee: 500,
      estimatedTime: '25-35 min',
      sortOrder: 1,
    },
  });

  const nearbyZone = await prisma.deliveryZone.upsert({
    where: { id: '00000000-0000-0000-0005-000000000002' },
    update: {
      tenantId: tenant.id,
      storeId: store.id,
      name: 'Bairros próximos (3-6km)',
      fee: 800,
      estimatedTime: '35-50 min',
      sortOrder: 2,
      isActive: true,
    },
    create: {
      id: '00000000-0000-0000-0005-000000000002',
      tenantId: tenant.id,
      storeId: store.id,
      name: 'Bairros próximos (3-6km)',
      fee: 800,
      estimatedTime: '35-50 min',
      sortOrder: 2,
    },
  });

  await prisma.deliveryZonePostalRange.upsert({
    where: { id: '00000000-0000-0000-0007-000000000001' },
    update: {
      tenantId: tenant.id,
      storeId: store.id,
      deliveryZoneId: centroZone.id,
      postalCodeStart: '01000000',
      postalCodeEnd: '01099999',
      isActive: true,
    },
    create: {
      id: '00000000-0000-0000-0007-000000000001',
      tenantId: tenant.id,
      storeId: store.id,
      deliveryZoneId: centroZone.id,
      postalCodeStart: '01000000',
      postalCodeEnd: '01099999',
      isActive: true,
    },
  });

  await prisma.deliveryZonePostalRange.upsert({
    where: { id: '00000000-0000-0000-0007-000000000002' },
    update: {
      tenantId: tenant.id,
      storeId: store.id,
      deliveryZoneId: nearbyZone.id,
      postalCodeStart: '01100000',
      postalCodeEnd: '01199999',
      isActive: true,
    },
    create: {
      id: '00000000-0000-0000-0007-000000000002',
      tenantId: tenant.id,
      storeId: store.id,
      deliveryZoneId: nearbyZone.id,
      postalCodeStart: '01100000',
      postalCodeEnd: '01199999',
      isActive: true,
    },
  });

  await prisma.coupon.upsert({
    where: { id: '00000000-0000-0000-0006-000000000001' },
    update: {
      tenantId: tenant.id,
      storeId: store.id,
      code: 'BEMVINDO10',
      type: 'PERCENTAGE',
      value: 10,
      minOrderValue: 2000,
      maxDiscount: 1500,
      isActive: true,
    },
    create: {
      id: '00000000-0000-0000-0006-000000000001',
      tenantId: tenant.id,
      storeId: store.id,
      code: 'BEMVINDO10',
      type: 'PERCENTAGE',
      value: 10,
      minOrderValue: 2000,
      maxDiscount: 1500,
      isActive: true,
    },
  });
  console.log('✅ Zonas por CEP e cupom de demonstração criados');

  console.log('\n🎉 Seed concluído!\n');
  console.log('Usuários de desenvolvimento associados ao Supabase Auth.');
  console.log(`\n  Loja: http://localhost:3000/${store.slug}`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error('❌ Erro no seed:', e);
    await prisma.$disconnect();
    process.exit(1);
  });
