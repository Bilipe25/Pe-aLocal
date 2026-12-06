# Auditoria de prontidão para produção — PedidoLocal

Data: 2026-12-06 · Branch: `codex/pwa-production-ready`

## Como foi feita

- Leitura da estrutura (`src/`: 618 arquivos, ~100 mil linhas), do schema Prisma (95 models, 84 migrations),
  de rotas, formulários, serviços e da configuração de infraestrutura (`wrangler.jsonc`, `next.config.ts`,
  `middleware.ts`).
- Execução local: `pnpm typecheck` ✅, `pnpm lint` ✅, `pnpm test` ✅ (291 arquivos, 1.770 testes passando, 2 ignorados).
- Cardápio público aberto no navegador em 375×812 (loja seed `burger-do-ze`).

**Não verificado:** o painel do lojista não foi aberto no navegador (o login passa pelo Supabase remoto), e
`next build`, `cf:build`, E2E e Lighthouse não foram rodados. As observações sobre o painel vêm do código.

## O que já está bom

A base técnica é sólida: idempotência e advisory lock no pedido, outbox transacional, máquina de estados,
rate limiters, cache por tags no R2, PWA, skeletons de carregamento, foco e ARIA bem cuidados, scroll-spy das
categorias funcionando, checklist de prontidão da loja. Ou seja, o que falta é sobretudo **produto e UX**
(onboarding, autonomia do lojista, acabamento do cardápio), não fundação.

---

## P0 — Bloqueadores de produção

### 1. Não existe onboarding: ninguém consegue criar estabelecimento, loja ou equipe pela interface

- `createTenantWithOwner` e `addTenantMember` (`src/server/services/tenant.service.ts:29`, `:71`) não têm
  nenhum chamador em `src/`, `prisma/` ou `tools/`.
- O admin mostra "Acessos da equipe (somente leitura)" (`src/app/(admin)/admin/tenants/[id]/page.tsx`).
- O lojista sem loja vê "Solicite a criação ao administrador da plataforma" (`dashboard/stores/page.tsx`), mas o
  admin também não tem como criar.
- Não há rota de cadastro nem de convite. Hoje um cliente novo só entra por seed ou SQL.

**Fazer:** fluxo de admin "Novo estabelecimento" (tenant + dono + primeira loja), página "Equipe" no painel
(convidar, mudar papel, desativar) e, idealmente, um assistente de primeira configuração para o dono.

### 2. ✅ Corrigido — Os formulários de configuração apagam o que o lojista digitou quando dá erro

> Corrigido com `src/components/shared/preserving-form.tsx` (envio via `onSubmit` + Transition, sem reset
> automático) aplicado aos 12 formulários abaixo. Teste de regressão: `tests/unit/preserving-form.test.tsx`.

Os formulários usam `<form action={handleSubmit}>` com campos não controlados (`defaultValue`). No React 19,
quando a função de `action` termina sem lançar erro, o React **reseta os campos não controlados**. Como
`handleSubmit` devolve o erro de validação em vez de lançar, o formulário volta para os valores antigos, a
mensagem de erro aponta para um campo que já não tem o que foi digitado e o lojista perde a edição. No caso de
sucesso, os campos piscam com o valor antigo até o `router.refresh()` chegar.

Arquivos afetados:

- `src/features/stores/components/store-general-form.tsx:48`
- `src/features/stores/components/address-form.tsx:49`
- `src/features/stores/components/store-settings-form.tsx:166`
- `src/features/stores/components/payment-settings-form.tsx:127`
- `src/features/stores/components/storefront-display-settings-form.tsx:137`
- `src/features/catalog/components/product-form.tsx:129`
- `src/features/catalog/components/category-form.tsx:73`
- `src/features/catalog/components/product-option-groups-editor.tsx:78`
- `src/features/coupons/components/coupon-form.tsx:84`
- `src/features/delivery/components/delivery-zone-form.tsx:108`
- `src/features/offers/components/combo-form.tsx:110`
- `src/features/offers/components/promotion-form.tsx:66`

**Fazer:** trocar para `onSubmit` com `event.preventDefault()` + `startTransition`, que não tem reset
automático, ou controlar os campos. É provavelmente a principal causa de "a configuração não funciona direito".
Escrever um teste que submete dados inválidos e confere que os valores continuam nos campos.

### 3. O ambiente de produção está configurado com recursos essenciais desligados

Em `wrangler.jsonc` (`env.production.vars`):

| Variável                         | Valor                     | Efeito                                                                           |
| -------------------------------- | ------------------------- | -------------------------------------------------------------------------------- |
| `APP_URL`                        | `*.workers.dev`           | Sem domínio próprio. A UI de slug diz `pedidolocal.com.br/` (texto fixo em `store-general-form.tsx`) |
| `MERCADO_PAGO_ENABLED`           | `false`                   | Sem pagamento online                                                             |
| `CONSUMER_VERIFICATION_PROVIDER` | `disabled`                | Sem verificação do consumidor (conta, favoritos sincronizados, reconhecimento)   |
| `WEB_PUSH_ENABLED` / `MERCHANT_WEB_PUSH_ENABLED` | `false`   | Sem alerta de novo pedido no celular do lojista                                  |
| `ORDER_EVENT_PUBLISH_MODE`       | `direct`                  | Outbox ainda não promovido (staging já usa `outbox`)                              |

**Fazer:** decidir o domínio, configurar Resend ou Bird para verificação, ativar push do lojista (é o que
garante que o pedido não seja perdido) e decidir se o MVP sai com Pix manual ou com Mercado Pago.

### 4. Há trabalho grande não commitado

São 48 arquivos modificados (+2.517/−1.295) e mais de 30 arquivos novos, incluindo **2 migrations não versionadas**
(`20260910173701_offer_verified_identity`, `20260910193500_offer_image_asset`) e alteração no
`schema.prisma`. Se isso se perder ou for parar no deploy pela metade, o banco e o código divergem.

**Fazer:** fechar a frente de ofertas, commitar, rodar `prisma migrate deploy` em staging e só então seguir.

### 5. Não existe tela de erro da aplicação

Não existe `src/app/error.tsx` nem `src/app/global-error.tsx`. No painel, só `reports/` e `dining-room/` têm
`error.tsx`. Qualquer exceção em catálogo, pedidos, PDV, configurações etc. mostra a tela padrão do Next, sem
a marca e sem "tentar novamente".

**Fazer:** `global-error.tsx`, `error.tsx` em `(dashboard)/dashboard/` e um `loading.tsx` por seção pesada.

---

## P1 — UX e design

### Cardápio público (mobile)

1. **Loja fechada:** "Fechada agora" aparece 3 vezes na primeira tela (banner do topo, selo no hero e texto
   cortado em "Abre…"). Banner e hero ocupam cerca de metade da tela antes do primeiro produto, e "Pronto em 30–50 min"
   continua aparecendo com a loja fechada. Unificar numa única faixa: "Fechada · abre domingo às 16h".
2. **Sem pedido agendado:** o schema não tem `scheduledFor`, então com a loja fechada a venda é perdida. No
   modal, o botão "Loja fechada" usa a cor primária e parece clicável, e o seletor de quantidade continua ativo.
   No mínimo, deixar o botão com aparência de desabilitado; no ideal, oferecer "Agendar para quando abrir".
3. **"A partir de" errado:** `product-modal.tsx:243` mostra "A partir de R$ 5,00" mesmo em produto sem opções.
   Só exibir quando houver opções que alteram o preço.
4. **Placeholder de imagem:** `product-image.tsx:98` mostra um ícone de imagem quebrada com "Imagem
   indisponível", o que passa sensação de erro para o consumidor. Usar um placeholder neutro da marca, ou um
   layout de card sem imagem quando o produto não tiver foto.
5. **Compartilhamento no WhatsApp sem imagem:** falta `metadataBase` (o próprio Next avisa no log). As URLs de
   `og:image` relativas resolvem para `localhost`, então o link do cardápio compartilhado sai sem prévia. Para um
   produto vendido por link no WhatsApp, isso é crítico. Definir `metadataBase` a partir de `APP_URL` ou do domínio da loja.
6. **Título duplicado:** "Sua sacola | Burger do Zé | Burger do Zé" (o template do layout repete o nome da loja).
7. **Termos e textos:** a navegação diz "Carrinho" e a página diz "Sua sacola", então é preciso escolher um termo. Em "Mais",
   o item "Ofertas e cupons" tem como subtítulo "Confira o cardápio da loja". Não há entrada para a conta do consumidor.
8. **Velocidade:**
   - A home da loja lê `searchParams` (`?coupon=`), o que força renderização dinâmica a cada acesso. Ler o cupom
     no cliente permitiria cachear a página inteira na borda.
   - O `middleware.ts` chama `supabase.auth.getClaims()` em **toda** requisição, inclusive no cardápio público.
     Restringir o matcher a `/dashboard`, `/admin`, `/api/*` e às rotas autenticadas.
   - `checkout-form.tsx` tem 2.781 linhas (um componente de ~2.000) e `pos-workspace.tsx` tem 2.491. Quebrar
     por etapa e carregar sob demanda.

### Painel do estabelecimento

1. **Autonomia de marca:** logo, capa, cores, banners, imagens de categoria e domínio só podem ser editados
   pelo super admin (`/admin/tenants/[id]/stores/[storeId]/customization`, protegido por `requireSuperAdmin`).
   Isso contradiz o `PRODUCT.md` ("autonomia sobre sua marca"). Abrir um editor simplificado (logo, capa,
   cor, banners) em "Minha loja".
2. **Configuração espalhada:** 7 subpáginas em `stores/[id]/*`, mais as entregas em `/dashboard/delivery`, mais a
   personalização no admin. O checklist de prontidão ajuda, mas falta um **assistente guiado** na primeira vez
   (dados → horário → entrega/retirada → pagamento → primeiro produto → publicar).
3. **Mobile:**
   - São 13 itens num menu gaveta, sem barra inferior para o que se usa o tempo todo (Pedidos, PDV, Catálogo, Loja).
   - "Ver cardápio" fica escondido no celular (`hidden sm:inline-flex` em `dashboard/page.tsx`).
   - Não há "Copiar link" / "Compartilhar" / "QR do cardápio" da loja (só existe QR de mesas). É a ação nº 1 de um
     lojista novo.
4. Rotas legadas `/dashboard/store/*` só redirecionam e podem ser removidas depois de um ciclo.

---

## P2 — Técnico, segurança e higiene

- **Cabeçalhos:** não há `Content-Security-Policy` nem `Strict-Transport-Security` (`middleware.ts`,
  `next.config.ts`, `public/_headers`).
- **Slugs reservados:** existem duas listas divergentes (`src/schemas/store.ts:17` e `src/lib/utils.ts:47`).
  `offline`, `auth`, `access-help`, `access-denied`, `access-pending`, `forgot-password` e `reset-password` passam
  na validação, mas seriam sombreados pelas rotas estáticas, deixando a loja inacessível. Unificar a lista e
  gerá-la a partir das rotas de `src/app`.
- **Arquivos públicos indevidos:** `public/prototypes/` (4 protótipos com fontes e telas) e os SVGs do scaffold
  (`next.svg`, `vercel.svg`, `file.svg`, `globe.svg`, `window.svg`) vão para produção.
- **Dev local:** `images` e `STORE_ASSETS_R2` estão com `remote: true`. Sem `wrangler login`, o `pnpm dev`
  registra `unhandledRejection` e todas as imagens aparecem como quebradas. O servidor caiu uma vez durante a
  análise. Usar bindings locais por padrão e deixar o modo remoto como opção.
- **Monitoramento de erros:** não encontrei captura de erros no cliente (Sentry ou equivalente); há só os logs do Workers.
- **Schema:** `@@index([slug])` em `Store` é redundante com `@unique`. O default `America/Fortaleza` para `timeZone`
  deveria vir do cadastro. Os dois sistemas de ofertas (`StoreCombo`/`StoreProductPromotion` legados e
  `StoreOffer*` canônico) coexistem, então é preciso planejar a remoção do legado.

---

## Ordem sugerida

1. Commitar a frente de ofertas e validar as migrations em staging (P0-4).
2. Corrigir o reset dos formulários e adicionar testes (P0-2).
3. Telas de erro e loading (P0-5).
4. Onboarding: admin cria estabelecimento, painel gerencia equipe (P0-1).
5. Configuração de produção: domínio, `metadataBase`, verificação, push do lojista (P0-3, P1-cardápio-5).
6. Acabamento do cardápio: loja fechada, "A partir de", placeholder, termos, título (P1).
7. Painel mobile: barra inferior, compartilhar link/QR, editor de marca para o lojista, assistente de configuração (P1).
8. Agendamento de pedidos, CSP/HSTS, slugs, limpeza de `public/`, middleware só nas rotas autenticadas (P1/P2).
9. Rodar `pnpm build`, `cf:build`, E2E mobile e Lighthouse no cardápio, e registrar as métricas (LCP, INP, JS inicial).
