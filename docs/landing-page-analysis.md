# Página inicial do PedidoLocal: análise e proposta

> Análise feita em 15/12/2026 na branch `codex/pwa-production-ready`. Nenhum código foi alterado.
> Arquivo analisado: `src/app/(public)/page.tsx` (276 linhas, um único componente), com `src/app/layout.tsx`, `src/app/robots.ts`, `src/app/sitemap.ts`, `src/app/globals.css` e `docs/design-system.md`.
> A página foi vista rodando em `localhost:3000` em 1440×900 e 375×812.

---

## 1. Resumo

A home atual não vende o PedidoLocal. Ela parece um protótipo: uma tela e meia, nenhuma imagem real, um "mockup" feito de barras cinza e nenhum preço, recurso, depoimento ou FAQ.

O mais grave é que **um dono de restaurante interessado não tem como virar cliente**:

- "Tenho um estabelecimento" leva ao `/login`.
- "Solicitar acesso" leva a `/access-help`, que diz que o painel "é reservado às pessoas cadastradas pela sua loja".

O lead chega à página e não tem para onde ir.

O produto é muito melhor que a página. Ele tem Pix automático, entrega por regiões, agendamento, mesas com QR, PDV, KDS, cupons e combos, fidelidade, conta do cliente, push, relatórios e domínio próprio, e a loja de demonstração (`/burger-do-ze`) é bonita. A proposta abaixo coloca esse produto na vitrine:

- ter um caminho de conversão de verdade (formulário + WhatsApp agora; teste grátis automático depois);
- falar só com o lojista;
- mostrar dinheiro economizado (calculadora contra comissão de marketplace);
- publicar os preços dos três planos;
- tratar as objeções no FAQ;
- usar telas reais do produto;
- manter a identidade "balcão do bairro" (Papel, Tinta, Pimenta, Kraft), que já é um diferencial, com acabamento muito melhor.

---

## 2. Diagnóstico da página atual (por prioridade)

### P0: bloqueia receita

| # | Problema | Onde | Por que importa |
|---|---|---|---|
| 1 | **Não existe caminho de cadastro, contato ou demonstração para um lojista novo.** Os CTAs de lojista levam ao login ou a uma página que manda "pedir ao responsável da loja". | `page.tsx:44-55, 79-96`; `(auth)/access-help/page.tsx` | Todo o tráfego pago ou orgânico se perde. A conversão é praticamente zero. |
| 2 | **A página fala com dois públicos.** O eyebrow diz "Para quem pede e para quem atende", e o CTA principal ("Quero pedir") manda o *consumidor* para uma hamburgueria demo. Não existe diretório de lojas, então o consumidor não tem o que fazer aqui. | `page.tsx:61-85` | O CTA de maior destaque é o que não gera receita. Quem paga é o lojista. |
| 3 | **Sem preços nem planos.** Essencial, Profissional e Completo existem no código (`src/domain/entitlements/plans.ts`) mas não aparecem na página, e não há valores definidos em lugar nenhum. | — | Pequeno empresário quer saber "quanto custa" antes de falar com alguém. Anota AI e Cardápio Web publicam preço. |
| 4 | **Não há cobrança nem cadastro self-service no produto.** Lojas são criadas à mão pelo super admin (veja a auditoria do super admin). | `tenant.service.ts` | Define o CTA possível hoje ("Falar com a gente / Quero minha loja", com formulário) e o roadmap (teste grátis automático). |

### P1: credibilidade e clareza

5. **Proposta de valor genérica.** "Seu negócio local online, do seu jeito" não diz *restaurante*, *delivery*, *pedido* nem *comissão*. A promessa forte ("sem comissões de marketplace") aparece só no fim do parágrafo e num rodapé de CTA.
6. **Nenhuma imagem real.** O cartão do hero é um esqueleto de carregamento (barras cinza e quadrados bege) e parece inacabado. Já existem telas reais em `public/pwa/screenshots/` (painel e cozinha, wide e narrow) e a loja demo tem foto de produto.
7. **O produto está escondido.** Nenhum dos ~15 recursos (Pix automático, KDS, PDV, QR de mesa, fidelidade, domínio próprio…) é citado. Os três cards "Configure / Publique / Receba" descrevem o processo, não o ganho.
8. **Zero prova social, zero garantia.** Sem depoimentos, números, selos, política de cancelamento, "sem fidelidade", nem quem está por trás da empresa.
9. **Rodapé sem dados de confiança.** Faltam termos de uso, política de privacidade (LGPD), CNPJ, contato, WhatsApp e redes sociais.
10. **Página curta demais para uma venda B2B.** São 1.326 px no desktop: hero, três cards, rodapé. Não há FAQ, preços nem CTA final.

### P2: SEO e metadados

11. **O `openGraph` da página substitui o do layout.** O merge do Next é raso, então `og:locale=pt_BR` e `og:site_name` somem da home (confirmado no HTML renderizado).
12. **Sem `og:image`, e `twitter:card` fica `summary`.** Ao compartilhar no WhatsApp, Instagram ou LinkedIn, o link aparece sem imagem, justamente no canal onde o público mais compartilha.
13. **Sem dados estruturados** (JSON-LD `Organization`, `SoftwareApplication` com `offers`, `FAQPage`).
14. **Título e palavras-chave desalinhados.** O título padrão do layout é "Sua lanchonete online", a keyword principal é "lanchonete", e a home usa "negócio local". As buscas que importam são "cardápio digital", "sistema de pedidos para delivery", "delivery sem comissão", "cardápio digital com Pix" e "cardápio QR code mesa".
15. **Sitemap com uma única URL de marketing.** Não há páginas de recursos, preços, segmentos ou comparativos para ranquear.

### P3: detalhes de UI, mobile e acessibilidade

16. No mobile, a linha "Solicitar acesso → • Sem comissões de marketplace" quebra e deixa o "•" órfão no fim da linha.
17. No mobile, o header mostra só "Entrar no painel" como botão sólido: o maior destaque do topo vai para quem *já é* cliente.
18. O H1 é quebrado à força em `block`; em 375 px fica bom, mas em larguras intermediárias (≈800 px) vira quatro linhas ("Seu negócio / local / online, do / seu jeito.").
19. Os ícones do lucide são todos iguais em peso e cor, e o eyebrow usa caixa-alta com tracking em toda seção. Fica com cara de template.
20. A acessibilidade está **boa** na base: `lang="pt-BR"`, alvos de toque de 44 px, `aria-hidden` nos ícones, `aria-labelledby` nas seções, foco visível e contraste AA (`brand-600 #C2410C` sobre `#FFFDF9` ≈ 5:1). Isso precisa ser mantido na reescrita.

### O que já está bom (manter)

- **Desempenho de base excelente.** É Server Component sem JS de cliente e sem imagens, então o LCP é o texto do H1. A nova página precisa continuar assim (veja §8).
- **Identidade visual com personalidade.** Papel, Tinta, Pimenta, Erva, Azulejo e Kraft, com Bricolage Grotesque e Space Mono. Isso foge do "SaaS roxo genérico" dos concorrentes (o Cardápio Web é roxo, por exemplo).
- **A loja demo funciona e é bonita.** É a melhor prova do produto.
- `robots.ts` bloqueia corretamente painel, checkout e API.

---

## 3. Referências pesquisadas e o que aproveitar (como ideia, não como cópia)

Preços e números abaixo vêm das páginas oficiais ou de comparativos de terceiros, lidos em dez/2026; confirme antes de citar publicamente.

| Referência | O que fazem bem | Ideia para o PedidoLocal |
|---|---|---|
| **Anota AI** (anota.ai) | Hero com benefício concreto: "o pedido já chega pronto no painel. Você só cuida da comida". CTA "Testar grátis por 7 dias" sem cartão. **Preço público** por faixa de pedidos (R$ 99,99 até 150 pedidos; R$ 199,99; R$ 299,99; anual com pedidos ilimitados). Taxas de pagamento online explícitas (Pix 0,99%). Formulário que abre conversa no WhatsApp. Depoimentos com números ("+30% em pedidos no 1º mês"). | Subheadline que descreve o dia do lojista, não a tecnologia. Preço público com transparência de taxas. O formulário termina no WhatsApp. Depoimentos com resultado numérico. *(Eles publicaram um FAQ com "[VALIDAR resposta oficial]": revisar conteúdo antes de publicar.)* |
| **Goomer** (goomer.com.br) | Números agregados grandes ("+400 mil negócios", "+R$ 100 milhões em economia de taxas", "suporte em menos de 1 min"). Cards por produto (Delivery, QR na mesa, Tablet, Totem). Plano grátis como porta de entrada. Formulário de qualificação ("quantas pessoas na operação"). | Organizar recursos por **momento de uso** (delivery, salão, cozinha). Destacar o tempo de resposta do suporte. Medir e publicar "economia em comissão" assim que houver dados reais. |
| **Cardápio Web** (cardapioweb.com) | "O cardápio digital mais completo do Brasil", com 3 pilares (vendas, atendimento, gestão), depoimentos em vídeo e selo RA1000. Contadores aparecem como "0" na página. | Pilares claros. Selo de reputação quando existir. **Lição negativa:** contador zerado ou número inventado destrói confiança; só publicar número real. |
| **Owner.com** (EUA) | Isca de lead fortíssima: "Get my AI report", com nota 36/100 para o restaurante. Cases com valores em dólar. Fotos dos donos, não de stock. Preço fixo mensal "0% commission" como manifesto contra marketplaces. | Ferramenta gratuita como isca: **calculadora de comissão** já (e, no futuro, "diagnóstico do seu cardápio"). Fotografia de gente real do bairro. Tom de manifesto: "o cliente é seu, não do aplicativo". |
| **ChowNow** (EUA) | Headline de controle ("Take control of every order, every customer"). Métrica de economia média ("$16K average annual savings"). CTA final emocional ("Let's take your revenue & relationships back"). Menu Grader como isca. | Fechar a página com um CTA de pertencimento e independência. Mostrar "economia média por ano" quando houver base. |
| **Toast / Square Online** | Entrada gratuita, cobrança via processamento de pagamento. Integração nativa com o PDV. | Mostrar que PDV + cozinha + delivery estão **num só lugar**, o que é diferencial contra quem vende só cardápio. |
| **Olaclick** | Página BR fora do ar no momento (404). Pelo FAQ em inglês: cardápio + PDV + robô de WhatsApp, "sem comissão por pedido", versão gratuita. | Confirma que "sem comissão" é o mínimo esperado: é preciso dizer **o que vem além disso**. |
| **Saipos** | Vende sistema de gestão completo, com cardápio incluído a partir de ~R$ 240/mês; usa muito conteúdo SEO ("quanto custa um cardápio digital"). | Estratégia de conteúdo: páginas que respondem às dúvidas de quem pesquisa no Google. |

### Padrões de conversão que se repetem (e por quê)

1. **Benefício em dinheiro no topo.** Todos falam de comissão, faturamento ou economia. Um lojista pequeno decide pelo bolso.
2. **Teste grátis sem cartão** (Anota AI) ou **demonstração guiada** (Owner, ChowNow). Para SMB brasileiro, o teste sem cartão + ajuda humana no WhatsApp é o padrão.
   - Referência de mercado (Userpilot, 2026): páginas sem barreira convertem ~2× mais em cadastro, mas convertem menos em pagante. Por isso, meça **pagantes**, não cadastros.
3. **Preço público no BR.** O lojista pequeno desconfia de "fale com vendas". Quem não publica (Goomer, Owner) compensa com plano grátis ou isca forte.
4. **WhatsApp como canal de venda.** É onde o dono de restaurante vive. Botão flutuante e formulário que termina numa conversa.
5. **Prova social rastreável.** Depoimento com nome, cidade, foto e número. Em 2026, prova social que não se confirma (em Google, Reclame Aqui ou Instagram da loja) é pior que nenhuma.
6. **FAQ que responde às objeções de dinheiro e risco:** taxa, contrato, cancelamento, tempo para ficar no ar, "uso junto com iFood?".

### Contexto de mercado para o argumento "sem comissão"

Valores relatados em 2026, a confirmar:

- **iFood Plano Básico:** 12% de comissão + ~3,2% de pagamento online + mensalidade (~R$ 110–150 acima de R$ 1.800/mês de faturamento). Total ≈ 15% por pedido.
- **iFood Plano Entrega:** 23% + taxa de pagamento online, ≈ 26–27%.
- Num pedido de R$ 100, sobram ~R$ 85 (Básico) ou ~R$ 74 (Entrega) antes dos custos do lojista.

Use esses números **na calculadora**, com fonte e data, e sem citar marca em anúncio comparativo sem revisão jurídica. A forma segura é "marketplaces cobram de 12% a 27% por pedido".

---

## 4. Decisões de negócio que destravam a página (Fase 0)

### 4.1 Decididas em 15/12/2026

| Item | Decisão |
|---|---|
| Preço do plano básico (Essencial) | **R$ 30,00/mês** |
| Preço do plano Completo | **R$ 50,00/mês** |
| Plano Profissional | **R$ 40,00/mês** (três planos mantidos; o Profissional fica em destaque como "Mais escolhido") |
| Teste grátis | **1 mês (30 dias)** |
| WhatsApp comercial | **(79) 99860-1651**; link `https://wa.me/5579998601651` |
| Headline | **Opção A**: "Venda direto pelo seu cardápio. Sem comissão por pedido." |
| Imagem do hero | Captura real da loja demo no celular (Burger do Zé, com foto do produto e a barra "Ver sacola") |

Consequências para a página:

- **Preço é argumento de venda.** R$ 30 e R$ 50 ficam bem abaixo do mercado (Anota AI a partir de R$ 99,99; Cardápio Web ~R$ 115–170; Saipos ~R$ 240). A página pode mostrar o preço no próprio hero: "a partir de R$ 30/mês" ou "menos de R$ 1 por dia".
- **A calculadora fica muito mais forte.** Exemplo: 300 pedidos × R$ 50 a 12% dá ≈ R$ 1.800/mês em comissão, contra R$ 50 fixos.
- **Microcopy do hero:** "1 mês grátis · Sem cartão · Sem comissão por pedido · Cancele quando quiser".
- **Ainda faltam:** CNPJ e textos legais, e-mail e horário de atendimento, decisão sobre plano anual e em qual plano entra a impressão de pedidos.

### 4.2 Lista original de decisões

A página não fica pronta sem estas decisões do dono do produto:

1. **Preço dos planos.** *(Decidido acima: R$ 30 e R$ 50.)* Sugestão original de faixa, pelo mercado BR:

   | Plano | Mensal | Anual |
   |---|---|---|
   | Essencial | R$ 79–99/mês | 2 meses grátis |
   | Profissional | R$ 149–179/mês | 2 meses grátis |
   | Completo | R$ 249–299/mês | 2 meses grátis |

   Todos sem comissão por pedido e sem limite de pedidos. Pedidos ilimitados é um diferencial contra o modelo por faixa da Anota AI.

2. **Oferta de entrada.** *(Decidido: 1 mês grátis.)* Recomendação original: **14 dias grátis sem cartão + implantação assistida grátis** ("a gente monta seu cardápio com você"). Enquanto não houver cadastro automático, a oferta é "Quero minha loja", com formulário, contato em até 1 dia útil e loja no ar em até 48 h.

3. **Número de WhatsApp comercial**, e-mail e horário de atendimento.

4. **Dados legais.** Razão social, CNPJ, termos de uso e política de privacidade (LGPD).

5. **Taxas de pagamento.** O Pix automático usa o Mercado Pago, que cobra a própria taxa. A página precisa dizer isso ("taxa do Mercado Pago, sem acréscimo nosso").

6. **Impressão de pedidos.** *(Decidido: imprimir pelo botão em todos os planos; automática no Profissional e no Completo.)* Só anunciar depois das migrations de impressão (veja `docs/operations/printing.md`) em produção e do teste em impressora térmica.

7. **Programa "Lojas fundadoras"**, para gerar prova social honesta: as primeiras 20–30 lojas pagam preço travado ou têm desconto em troca de depoimento, foto e autorização para citar o nome.

---

## 5. Nova arquitetura da página (seção por seção)

Público único: **dono ou gerente de restaurante, lanchonete, pizzaria, açaíteria ou marmitaria** que hoje vende por WhatsApp ou marketplace.

O caminho do consumidor ("Quero pedir") sai da home. No máximo, um link discreto no rodapé.

| # | Seção | Objetivo | Conteúdo | CTA |
|---|---|---|---|---|
| 0 | **Header fixo** | Navegar e converter de qualquer ponto | Logo; âncoras *Recursos · Como funciona · Preços · Dúvidas*; "Entrar" como link de texto discreto | Botão sólido **"Quero minha loja"** (mobile: menu + botão) |
| 1 | **Hero** | Dizer em 5 segundos o que é, para quem e o ganho | Eyebrow "Cardápio digital e pedidos para restaurantes"; H1 com dinheiro/independência; subheadline com os 4–5 recursos-chave; microcopy de segurança abaixo do CTA ("1 mês grátis · sem cartão · sem comissão por pedido"); visual com **celular real da loja demo** + cartão flutuante "Novo pedido #0042 · R$ 58,90 · Pix aprovado" + tela do painel ao fundo | Primário **"Quero minha loja"**; secundário **"Ver uma loja funcionando"** (abre `/burger-do-ze` em nova aba ou modal com iframe de celular) |
| 2 | **Faixa de confiança** | Reduzir o risco percebido logo abaixo da dobra | Ícones + texto curto: "Pix automático com Mercado Pago" · "Seu cliente não baixa app" · "Sem fidelidade, cancele quando quiser" · "Seus dados e seus clientes são seus". Mais tarde, logos das lojas fundadoras. | — |
| 3 | **Problema** | Fazer o lojista sentir a dor | "A cada R$ 100 vendidos no aplicativo, até R$ 27 ficam pelo caminho." Três dores: comissão, cliente que não é seu, guerra de preço dentro do app. Tom empático, sem atacar marcas. | Link "Calcule quanto você paga" (âncora para a seção 7) |
| 4 | **Como funciona (3 passos)** | Mostrar que é simples e rápido | 1. **Monte o cardápio** (ou a gente monta com você). 2. **Divulgue seu link e QR Code** (Instagram, WhatsApp, mesa, sacola). 3. **Receba e prepare**: o pedido toca no painel e vai para a cozinha. Prazo: "no ar em até 48 h". Cada passo com miniatura real. | "Quero minha loja" |
| 5 | **Recursos por momento do pedido** (abas ou blocos alternados) | Mostrar profundidade sem virar lista técnica | **Vender:** cardápio bonito com fotos, combos e ofertas, cupons, agendamento. **Receber:** Pix automático ou manual, entrega por bairro/região com taxa, retirada. **Operar:** painel de pedidos em tempo real com alerta, tela da cozinha (KDS), PDV de balcão, notificações push. **Salão:** mesas com QR Code. **Fidelizar:** conta do cliente, fidelidade, cliente recorrente. **Crescer:** relatórios, domínio próprio, sua marca sem a nossa. Cada bloco com **screenshot real** e um selo do plano mínimo ("Profissional"). | "Ver planos" |
| 6 | **Para quem é** | Identificação + SEO | Cards de segmento: Hamburgueria, Pizzaria, Açaí e sorvete, Marmitaria e restaurante, Lanchonete e padaria, Bar e petiscaria. Cada um com foto e um benefício específico (ex.: pizzaria → "meio a meio e bordas como adicionais"). Depois viram páginas próprias (`/para/pizzaria`). | — |
| 7 | **Calculadora de economia** | Isca principal; transforma interesse em número | Entradas: pedidos por mês (slider), ticket médio (R$), comissão atual (12% / 23% / personalizado). Saída grande em Space Mono: **"Você deixa ~R$ 3.240 por mês em comissões"** e **"Com o PedidoLocal Profissional: R$ 179 fixos"**. Nota de rodapé com a fonte e a data das taxas e a mensagem "estimativa; marketplace também traz clientes novos". | **"Quero economizar isso"**, que abre o formulário com os números já preenchidos |
| 8 | **Canal próprio vs. marketplace** | Desarmar a objeção "não vou largar o iFood" | Tabela de duas colunas, "No aplicativo" vs. "No seu canal", com linhas de comissão, dono do cliente, contato para recompra, sua marca, promoções próprias e concorrência na mesma tela. Mensagem: **"Use os dois: o aplicativo para ser descoberto, o seu canal para o cliente voltar."** | — |
| 9 | **Prova social** | Credibilidade | Fase inicial (poucos clientes): (a) loja demo em destaque; (b) depoimento das lojas fundadoras com foto, nome, cidade e @ do Instagram; (c) bloco "Quem está por trás", com foto do fundador e uma frase (empresa brasileira, suporte humano). Depois: números reais (lojas, pedidos processados, R$ economizados) e selo do Reclame Aqui. **Nunca inventar números nem depoimentos.** | — |
| 10 | **Preços** | Decisão | 3 cards: **Essencial**, **Profissional** (destacado "Mais escolhido") e **Completo**. Toggle **Mensal / Anual (2 meses grátis)**. Em cada card: preço em Space Mono, "para quem…" (Essencial: começando no delivery; Profissional: delivery + salão + cozinha; Completo: marca própria e fidelização), 6–8 itens com check e o CTA. Abaixo: "Comparar todos os recursos" (tabela expansível gerada de `STORE_PLANS` para não divergir do produto) e garantias (sem comissão, sem fidelidade, implantação grátis, troque de plano quando quiser). Taxas de pagamento explicadas. | Cada card: **"Começar com o [Plano]"**, que abre o formulário com o plano pré-selecionado |
| 11 | **Implantação e suporte** | Remover o medo do "não sei mexer" | "A gente monta seu cardápio com você", "Suporte humano no WhatsApp", "Treinamento da equipe em 30 min", com foto de uma pessoa real atendendo. | "Falar no WhatsApp" |
| 12 | **Perguntas frequentes** | Matar objeções | 10–12 perguntas em `<details>` acessível (lista na §7.3). Também gera o JSON-LD `FAQPage`. | "Ainda tem dúvida? Fale com a gente" |
| 13 | **CTA final** (fundo Tinta escuro) | Fechar | "O cliente é seu. O lucro também." + subtítulo + os dois CTAs + microcopy de segurança. | **"Quero minha loja"** / "Falar no WhatsApp" |
| 14 | **Rodapé completo** | Confiança, SEO e navegação | Colunas Produto (recursos, preços, loja demo), Segmentos, Empresa (sobre, contato, blog no futuro), Legal (termos, privacidade, CNPJ), contato (WhatsApp, e-mail, Instagram). Link discreto "Procurando onde pedir? Veja a loja demo". | — |
| + | **Elementos globais** | Conversão contínua | Botão flutuante de WhatsApp (canto inferior direito; no mobile, sem cobrir a barra de CTA); barra fixa de CTA no mobile depois que o hero sai da tela; modal ou página `/quero-minha-loja` com o formulário. | — |

### Formulário de lead ("Quero minha loja")

Seção nova ou rota `/comecar`.

- **Campos (no máximo 6):** nome, WhatsApp, nome do estabelecimento, cidade/UF, segmento (select), "como vende hoje?" (WhatsApp / iFood ou outros / salão / ainda não vende). Plano de interesse e números da calculadora vão em campos ocultos.
- **Proteção:** Turnstile (a chave `NEXT_PUBLIC_TURNSTILE_SITE_KEY` já existe no `.env.example`) e consentimento LGPD com uma linha clara.
- **Depois do envio:** tela de "Recebemos! Vamos te chamar no WhatsApp em até 1 dia útil", com botão "Prefiro chamar agora" (link `wa.me` com mensagem pré-preenchida: nome da loja + plano).
- **Backend:** tabela `Lead`, notificação ao super admin (e-mail ou push) e lista de leads no `/admin`, com status *novo → em contato → loja criada → perdido*. O botão "Criar loja a partir do lead" reaproveita o provisionamento atual.

---

## 6. Direção visual

**Conceito: "o balcão do bairro, bem-feito".** É acolhedor como a comanda de papel e preciso como um sistema profissional. A identidade atual é mantida e ganha acabamento editorial; não é preciso trocar de marca.

### 6.1 Paleta (tokens que já existem)

| Papel na página | Token | Uso |
|---|---|---|
| Fundo base | **Papel** `#FFFDF9` | Maioria das seções |
| Fundo alternado | `surface-secondary` `#F5F0E8` | Seções pares, para dar ritmo |
| Destaque quente | **Kraft** `#EFE0C3` | Cards em forma de "comanda" (calculadora, card de preço destacado, depoimentos) |
| Texto e seções escuras | **Tinta** `#241C15` | Corpo de texto; fundo do CTA final, da faixa de comparação e, opcionalmente, do hero do mockup |
| Ação | **Pimenta** `#D9480F` / `brand-600 #C2410C` | **Só** botões primários, links de ação e o número principal da calculadora. Quanto mais raro, mais chama atenção. |
| Ganho e sucesso | **Erva** `#3F7D58` | "Você economiza", checks dos planos, "Pix aprovado" |
| Informação | **Azulejo** `#3B6E8F` | Selos de plano ("Profissional"), notas e links de apoio |

Regras:

- No máximo **uma** seção de fundo escuro a cada 3–4 seções.
- Sem gradiente arco-íris nem glassmorphism. No máximo um gradiente radial sutil de Pimenta a 6–8% atrás do mockup do hero.
- Verificar o contraste AA de todo texto sobre Kraft (Tinta sobre Kraft ≈ 13:1, ok).

### 6.2 Tipografia

- **Bricolage Grotesque** nos títulos. Carregar também 500 e 800, não só 700, e usar o eixo de largura e tamanho óptico, se disponível, no H1 grande.
  - Escala: H1 **64–72 px** no desktop e **40–44 px** no mobile, `leading 1.0–1.05`, `tracking -0.02em`.
  - H2: 40/32 px. H3: 20–22 px.
- **Inter** no corpo: 17–18 px no desktop e 16 px no mobile, linha de 1,6, largura máxima de ~62 caracteres.
- **Space Mono** só para "números de balcão": preços, número do pedido, valores da calculadora e o "R$ 0 de comissão". Vira assinatura visual.
- Eyebrows em caixa-alta só em 2–3 seções-chave (hoje estão em todas).

### 6.3 Imagens e mockups

1. **Telas reais, sempre.**
   - Loja demo no celular (moldura de iPhone/Android neutra e fina).
   - Painel de pedidos no notebook.
   - KDS num tablet na horizontal.
   - Reaproveitar `public/pwa/screenshots/*.webp` como ponto de partida; produzir capturas novas com dados de demo bonitos (fotos de produto em todos os itens, pedidos com nomes e valores plausíveis).
2. **Composição do hero.** Celular em primeiro plano levemente inclinado (≤ 4°), painel desfocado ao fundo e 1–2 "cartões flutuantes" de UI: notificação de novo pedido, "Pix aprovado", "Saiu para entrega".
3. **Fotografia de pessoas e comida.** Donos reais (das lojas fundadoras) no balcão, mão segurando celular com o cardápio, sacola de delivery com adesivo de QR Code. Luz natural e quente. **Evitar** stock genérico de "chef sorrindo de braços cruzados" e ilustrações 3D.
4. **Motivo gráfico próprio: a comanda.** Borda serrilhada (CSS `mask`) em cards Kraft, numeração em Space Mono ("#01, #02, #03" nos passos) e linha pontilhada como divisor. É a assinatura da marca, sem custo de ilustração.
5. **Ícones.** Lucide com traço 1.75 dentro de um "selo" circular Kraft. Substituir ícones genéricos por ícones de contexto (moto, QR, panela, ticket).
6. **Formatos.** AVIF/WebP via `next/image`, com `sizes` corretos e `priority` só na imagem do hero.

### 6.4 Microinterações (todas com `prefers-reduced-motion`)

- **Hero vivo.** O cartão "Novo pedido #0042" entra com *slide + fade* a cada ~4 s, alternando três estados (Novo → Em preparo → Saiu para entrega). Só CSS, sem biblioteca.
- **Calculadora.** O número de economia anima com contagem rápida (~400 ms) ao mexer no slider; a cor passa de Pimenta (perda) para Erva (economia).
- **Toggle de planos Mensal/Anual.** Preço com transição de troca vertical e selo "2 meses grátis" que aparece.
- **Botões.** Hover com leve elevação (`translateY(-1px)` + sombra) e seta do CTA que desliza 2 px. Foco visível com anel Pimenta.
- **Scroll.** Seções com *fade-up* de 8–12 px, uma vez só, via `IntersectionObserver` ou CSS `animation-timeline: view()` com fallback.
- **FAQ.** `<details>` nativo com ícone de "+" que gira e altura animada via `interpolate-size` onde houver suporte.
- **Barra de CTA no mobile.** Sobe quando o hero sai da tela e some perto do CTA final.

---

## 7. Copy sugerida

### 7.1 Hero (opções para testar)

**A. Dinheiro (recomendada para começar)**

> **Venda direto pelo seu cardápio. Sem comissão por pedido.**
> Cardápio digital, pedidos com Pix, entrega por bairro, mesas com QR Code e tela da cozinha num só lugar. Você paga uma mensalidade fixa, e o lucro de cada pedido fica com você.

**B. Independência**

> **O cliente é seu. O lucro também.**
> Tenha o seu próprio canal de pedidos: o cliente pede pelo celular, paga no Pix e o pedido toca direto na sua cozinha. Sem aplicativo no meio cobrando comissão.

**C. Simplicidade**

> **Seu delivery organizado, do pedido à cozinha.**
> Pare de anotar pedido no WhatsApp. Com o PedidoLocal, o cliente monta o pedido sozinho, paga no Pix e sua equipe acompanha tudo em tempo real.

- **Eyebrow:** "Cardápio digital e pedidos para restaurantes"
- **Microcopy sob o CTA:** "1 mês grátis · Sem cartão · Sem fidelidade · A gente monta seu cardápio com você"

### 7.2 CTAs

| Contexto | Texto |
|---|---|
| Primário (hoje, com formulário) | **Quero minha loja** · alternativa para teste: "Criar minha loja grátis" |
| Primário (com cadastro automático) | **Começar meu mês grátis** |
| Secundário | **Ver uma loja funcionando** |
| WhatsApp | **Falar com a gente no WhatsApp** |
| Calculadora | **Quero economizar isso** |
| Planos | **Começar com o Profissional** |
| Header | **Quero minha loja** (e "Entrar" como link) |

Títulos de seção:

- Problema: "A cada R$ 100 no aplicativo, até R$ 27 ficam pelo caminho."
- Como funciona: "Sua loja no ar em até 48 horas."
- Recursos: "Tudo o que acontece entre o 'tô com fome' e o 'saiu pra entrega'."
- Comparação: "Use os dois. Mas faça o cliente voltar pelo seu canal."
- Preços: "Preço fixo. Pedidos ilimitados. Zero comissão."
- Suporte: "Você não fica sozinho."
- CTA final: "O cliente é seu. O lucro também."

### 7.3 FAQ (objeções a responder)

1. **Vocês cobram comissão ou taxa por pedido?** Não. Você paga só a mensalidade do plano. Pagamentos online seguem a taxa do Mercado Pago.
2. **Quanto tempo leva para minha loja ficar no ar?**
3. **Meu cliente precisa baixar aplicativo?** Não: é um link que abre no celular e pode ser "instalado" na tela inicial.
4. **Como recebo pelo Pix?** Manual (sua chave) ou automático (Mercado Pago, com confirmação na hora).
5. **Posso continuar no iFood e em outros aplicativos?** Sim. A ideia é levar seus clientes fiéis para o seu canal.
6. **Quem faz a entrega?** Você ou seus entregadores. Você define bairros, regiões e taxas.
7. **Tem contrato de fidelidade? Posso cancelar?**
8. **Preciso de CNPJ?** (decidir)
9. **Funciona para atendimento na mesa?** Sim: QR Code por mesa (plano Profissional).
10. **Posso usar meu próprio domínio e tirar a marca PedidoLocal?** Sim, no plano Completo.
11. **Os dados dos meus clientes são meus?** Sim. Explicar LGPD e exportação.
12. **Como funciona o suporte?** WhatsApp, horário, tempo de resposta.
13. **Posso trocar de plano depois?** Sim, a qualquer momento.

### 7.4 Tom de voz

Português do dia a dia do balcão, frases curtas, "você", verbos de ação. Falar em **pedido, cozinha, cliente, Pix e bairro**, não em "solução", "plataforma omnichannel" ou "potencialize". Números concretos sempre que possível.

---

## 8. Requisitos técnicos: SEO, desempenho e acessibilidade

### SEO

- Separar `metadata` da home, com título "Cardápio digital e pedidos sem comissão para restaurantes | PedidoLocal" (≤ 60 caracteres no núcleo) e description de 150–160 caracteres com "cardápio digital", "Pix" e "sem comissão".
- **Corrigir o merge do `openGraph`:** repetir `locale`, `siteName` e `images` na home, ou montar a partir de um helper compartilhado.
- **Imagem OG** de 1200×630 (estática ou `next/og` em `opengraph-image.tsx`) e `twitter:card = summary_large_image`.
- **JSON-LD:** `Organization` (logo, contato, sameAs) e `SoftwareApplication` (`applicationCategory: BusinessApplication`, `offers` por plano em BRL) na home; `FAQPage` gerado da mesma fonte do FAQ visível.
- Atualizar o título padrão do layout ("Sua lanchonete online") e as `keywords`.
- Novas URLs no `sitemap.ts`: `/precos`, `/recursos`, `/para/[segmento]`, `/comecar`, `/termos` e `/privacidade`. Depois, `/comparar/marketplace` e um blog.
- Headings: um único H1, H2 por seção e H3 nos cards.

### Desempenho (meta: Lighthouse mobile ≥ 95)

| Métrica | Meta |
|---|---|
| LCP | < 2,0 s |
| CLS | < 0,05 |
| INP | < 200 ms |

- **A página continua Server Component e estática.** Só três "ilhas" de cliente: calculadora, toggle de preço e formulário (este pode ficar em rota separada).
- Animações em CSS puro, sem framer-motion na home.
- Imagem do hero com `priority`, AVIF, `sizes` corretos e dimensões fixas (sem CLS). Demais imagens com `loading="lazy"`.
- Fontes: só os pesos usados. `Space_Mono` já tem `preload: false`; manter Bricolage e Inter com subset `latin`.
- Iframe da loja demo só ao clicar (facade), nunca na carga.
- Botão de WhatsApp como link `wa.me` simples, sem script de terceiros.
- Analytics leve e sem cookie (Cloudflare Web Analytics ou Plausible). Pixels de Meta/Google só com consentimento (LGPD).

### Acessibilidade

- Manter as boas práticas atuais (44 px, `aria-hidden`, foco visível, `lang`).
- Calculadora com `<input type="range">` + `<output>` rotulados e valor anunciado via `aria-live="polite"`.
- Abas de recursos com o padrão WAI-ARIA *tabs*, ou blocos empilhados no mobile (mais simples e acessível).
- `prefers-reduced-motion` desliga todo movimento não essencial.
- Contraste AA verificado em todos os pares (cuidado com texto `text-muted` sobre Kraft).
- Ordem de tabulação lógica e "Pular para o conteúdo".

---

## 9. Funcionalidades novas recomendadas

| Prioridade | Funcionalidade | Por quê | Esforço |
|---|---|---|---|
| **P0** | **Captura de leads** (formulário + Turnstile + tabela `Lead` + notificação + lista no `/admin`) | Hoje não existe entrada de clientes | M |
| **P0** | **Botão e links de WhatsApp** com mensagem pré-preenchida | Canal nº 1 do público | P |
| **P0** | **Páginas legais** (termos, privacidade, CNPJ no rodapé) | Confiança, LGPD e requisito para anúncios | P |
| **P1** | **Calculadora de economia** | Isca de conversão e argumento central | P–M |
| **P1** | **Seção de preços gerada a partir de `STORE_PLANS`** + preços num único arquivo de configuração | Evita divergência entre site e produto | P |
| **P1** | **Imagem OG + JSON-LD + metadados** | Compartilhamento no WhatsApp e SEO | P |
| **P1** | **Analytics de funil** (cliques em CTA, uso da calculadora, envio do formulário, origem/UTM) | Medir e melhorar | P |
| **P2** | **Cadastro self-service com teste grátis** (cria tenant + loja + entitlement do plano escolhido, convite por e-mail) | Escala sem depender do super admin | G |
| **P2** | **Cobrança recorrente** (Mercado Pago Assinaturas ou Asaas, com Pix recorrente e boleto) + bloqueio ao fim do teste | Receber sem processo manual | G |
| **P2** | **Painel de demonstração** (painel/KDS de leitura com dados fictícios, ou tour guiado por screenshots clicáveis) | O lojista "sente" a operação antes de comprar | M |
| **P2** | **Páginas por segmento** (`/para/pizzaria` …) e comparação "canal próprio vs. marketplace" | SEO de cauda longa | M |
| **P3** | **Diagnóstico grátis do cardápio** (cola o link do iFood ou Instagram e recebe uma nota com dicas), na linha do "report" da Owner e do Menu Grader da ChowNow | Isca diferenciada | G |
| **P3** | **Programa de indicação** (mês grátis para quem indica) | Boca a boca entre lojistas do bairro | M |
| **P3** | **Kit de divulgação** para o lojista (arte de QR para mesa e sacola, posts prontos) | Ajuda o cliente a ter sucesso, o que reduz cancelamento | M |

Esforço: P = até 1 dia, M = 2–4 dias, G = 1–2 semanas.

---

## 10. Plano de implementação em fases

### Fase 0: decisões (1–2 dias, dono do produto)

- Preços, oferta de teste, número de WhatsApp, dados legais, política de cancelamento e programa de lojas fundadoras (§4).
- Escolher a headline A, B ou C (começar pela A).
- Produzir capturas reais com a loja demo caprichada; idealmente, fotografar 1–3 lojistas reais.

### Fase 1: nova home publicável (≈ 1 semana)

1. Criar `src/components/marketing/` com seções isoladas: `hero`, `trust-strip`, `problem`, `how-it-works`, `features`, `segments`, `pricing`, `faq`, `final-cta`, `site-header` e `site-footer`. A home vira composição dessas seções.
2. Fonte única de conteúdo em `src/content/marketing.ts` (copy, FAQ, preços), reaproveitada por página, JSON-LD e OG.
3. Seção de preços lendo `STORE_PLANS` + preços da configuração.
4. Rota `/comecar` com o formulário de lead, Turnstile e tabela `Lead` (migração Prisma), notificação e lista simples no `/admin`.
5. Botão flutuante de WhatsApp e barra fixa de CTA no mobile.
6. Páginas `/termos` e `/privacidade`; rodapé completo.
7. SEO: metadados, OG image, JSON-LD (`Organization`, `SoftwareApplication`, `FAQPage`) e sitemap.
8. Critério de pronto:
   - Lighthouse mobile ≥ 95 nas quatro categorias;
   - teste de teclado e leitor de tela no hero, FAQ e formulário;
   - capturas em 375, 768, 1280 e 1440 px;
   - testes pontuais do formulário e do serviço de lead (sem rodar a bateria completa).

### Fase 2: conversão (≈ 1 semana)

1. Calculadora de economia integrada ao formulário (passa os números adiante).
2. Recursos com screenshots reais por momento do pedido e selo de plano.
3. Seção "Canal próprio vs. marketplace".
4. Microinterações do hero, preços e scroll, com `reduced-motion`.
5. Analytics de funil com UTMs; meta inicial de **visitante → lead ≥ 3–5%**.
6. Primeiros depoimentos das lojas fundadoras.

### Fase 3: escala (2–4 semanas)

1. Cadastro self-service + teste grátis de 30 dias (reaproveitando o provisionamento atômico de `tenant.service.ts` e convite por e-mail do Supabase).
2. Cobrança recorrente + avisos de fim de teste + bloqueio suave.
3. CTA primário vira "Começar meu mês grátis".
4. Páginas por segmento, comparação e primeiros artigos de SEO.
5. Painel de demonstração ou tour guiado.

### Fase 4: otimização contínua

- Testes A/B de headline, CTA e oferta (teste sem cartão vs. demonstração), sempre medindo **pagantes**, não só leads.
- Números reais na prova social (lojas ativas, pedidos, R$ economizados) assim que tiverem volume.
- Diagnóstico grátis do cardápio, programa de indicação e kit de divulgação.

---

## 11. Fontes consultadas

Consultadas em 15/12/2026; preços de terceiros são indicativos.

- Anota AI: https://anota.ai/
- Goomer: https://goomer.com.br/
- Cardápio Web: https://www.cardapioweb.com/ · termos: https://cardapioweb.com/termos-de-uso.pdf
- Owner.com: https://www.owner.com/ · preços: https://owner.com/pricing · https://www.g2.com/products/owner-com/pricing
- ChowNow: https://get.chownow.com/ · https://get.chownow.com/pricing/
- Olaclick (FAQ): https://olaclick.com/en/faq/
- Comparativo de cardápios digitais 2026: https://hackceleration.com/pt/labs/melhor/cardapio-digital-restaurante
- Saipos, quanto custa um cardápio digital: https://saipos.com/cardapio-digital/quanto-custa-um-cardapio-digital
- Planos iFood: https://saipos.com/integracoes/ifood/planos-ifood · https://blog.bling.com.br/como-precificar-no-ifood/
- Boas práticas de landing SaaS e teste grátis: https://userpilot.com/blog/saas-landing-pages/ · https://userpilot.com/blog/free-trial-landing-page/ · https://lovable.dev/pt-br/guides/saas-website-best-practices
- Online ordering 2026 (EUA): https://merchants.doordash.com/en-us/blog/best-online-ordering-for-restaurants
