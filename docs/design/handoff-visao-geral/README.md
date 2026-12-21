# Handoff · Visão geral (celular e computador)

Tela inicial do painel do lojista PedidoLocal (aba **Início** no celular, item **Visão geral** na barra lateral do computador).

**O que vem no pacote**

| Arquivo | Para que serve |
|---|---|
| `telas/visao-geral-celular-aberta.png` | Celular (390 px), loja aberta com pendências |
| `telas/visao-geral-celular-fechada.png` | Celular, loja fechada e sem pendências |
| `telas/visao-geral-celular-escuro.png` | Celular, modo escuro |
| `telas/visao-geral-computador.png` | Computador (1440 px) |
| `telas/visao-geral-computador-escuro.png` | Computador, modo escuro |
| `preview/*.html` | As mesmas telas em HTML estático, para inspecionar medidas no navegador |
| `tokens.css` | Cores (claro em `:root`, escuro em `.dark`) e a animação do ponto de status |
| `VisaoGeral.tsx` | Referência em Next.js + Tailwind (troque pelos componentes que já existem) |
| `fonte/` | Arquivos originais do canvas |

---

## 1. Ideia da tela

A tela atual mostra números; a nova responde **"o que eu preciso resolver agora?"**. A ordem dos blocos segue a urgência:

1. **Operação agora** — status da loja + fila de pedidos + botão para a central.
2. **Precisa de atenção** — pendências com a ação ao lado.
3. **Hoje** — números do dia + resumo da IA.
4. **Atalhos** — PDV, Cozinha, Produtos, Ver cardápio.
5. **Avaliações** e **Divulgue seu cardápio**.

Nada aqui exige dado novo no banco: tudo já aparece na tela atual ou em outras telas do painel.

## 2. Layout

**Celular (390):** topo do painel (56) → título "Visão geral" (Newsreader 600, 30/36) + data (13, `--tx2`) → blocos em coluna, margem lateral 16, espaço entre blocos 14 → navegação de baixo (76, Início ativo). **Sem botão flutuante da IA.**

**Computador (≥ 1024):** barra lateral (240) + área principal com padding 28/32 e largura máxima 1280. Duas colunas com `flex-wrap`:
- Esquerda (`flex: 2 1 560px`): Operação agora · Hoje (4 números em linha) · Atalhos (4 colunas).
- Direita (`flex: 1 1 340px`): Precisa de atenção · Avaliações · Divulgue.
- Espaço entre colunas e blocos: 20. Abaixo de ~940 px a direita desce para baixo da esquerda.
- Cabeçalho: título (36/44) + data à esquerda; **Ver cardápio** (secundário) e **Novo pedido no PDV** (primário) à direita.
- **"Perguntar à IA" sai do canto da tela e vai para o topo** (botão com `Ctrl K`), para não cobrir conteúdo.

## 3. Blocos

### 3.1 Operação agora (cartão verde)
- Fundo `--side` (#173A2F; escuro #0F2820), texto branco, raio 14, padding 18/16 (celular) ou 24 (computador). Ícone de sacola decorativo, 5% de opacidade, no canto superior direito (`aria-hidden`).
- **Linha de status:** ponto 10 px `#7FD3A0` com animação `pulse` (para com `prefers-reduced-motion`) · "Recebendo pedidos" (700) · "· fecha amanhã às 00:00" (`#B9CEC4`).
- **Frase principal** (Newsreader 600, 28/34 celular, 34/40 computador): muda com a fila — "1 pedido esperando você", "N pedidos esperando você", "Nenhum pedido esperando" (com fila vazia).
- **Fila:** 3 blocos clicáveis, cada um abre a central filtrada:
  - *Aguardando* — fundo branco, texto `#A2320B`, rodapé "Aceitar →" quando > 0. Destaque só quando > 0; com 0 fica igual aos outros.
  - *Em preparo* e *Prontos ou em rota* — fundo branco 8% + borda branca 12%; "Nada agora" quando 0 (só no computador).
  - Celular: número 34/38 + ícone à direita, rótulo 12/600 embaixo, altura mín. 104. Computador: ícone + rótulo em cima, número 40/44, altura mín. 128.
- **Ação principal:** "Abrir central de pedidos →" (primário, 52 de altura; largura total no celular).
- **Computador:** botão "Mudar status ▾" no canto (abre o mesmo menu do status "Aberta" do topo).
- **Loja fechada** (`telas/…-fechada.png`): ponto cinza sem animação · "Loja fechada · clientes veem o cardápio, mas não pedem" · frase "Tudo em dia por aqui" · sem blocos de fila · botão "Abrir a loja agora".

### 3.2 Precisa de atenção
- Cartão branco, cabeçalho "Precisa de atenção" (17/700) + etiqueta `aviso` com a contagem ("3 itens").
- Cada linha (mín. 72): ícone 40×40 com fundo do tom · título 15/600 · descrição 13/18 `--tx2` · botão secundário com o verbo da ação.

| Pendência | Tom | Ação | Destino |
|---|---|---|---|
| N pedidos abertos há mais de 24 h | aviso | Revisar | Central de pedidos filtrada (abertos > 24 h) |
| Produto esgotado (um por produto, ou "N produtos esgotados") | aviso | Vender | Volta a vender direto; com vários, abre o filtro Esgotados do Catálogo |
| N avaliações sem resposta | informação | Responder | Avaliações, com "Responder com IA" |

- Ordem: pedidos → cardápio → avaliações. Linhas somem quando resolvidas.
- **Sem pendências:** o cartão vira uma linha só: ícone `check` em `--okB` · "Nada pendente" · "Pedidos, cardápio e avaliações estão em dia."

### 3.3 Hoje
- Cabeçalho "Hoje" + "Pedidos criados no dia local desta unidade." + link "Relatórios".
- 4 números (celular 2×2, computador 1×4), divisórias `--bd2`. Cada um: rótulo 13 `--tx2` · valor 26/32 700 · legenda 12 `--tx2`.
  - Pedidos — "criados hoje" · Concluídos — "entregues ou retirados" · Vendas — "pedidos concluídos" · Ticket médio — "—" em `--tx3` com "aparece com o 1º pedido".
- Faixa da IA no rodapé (fundo `--orS`): ícone IA · "Resumo do dia com IA" + explicação · botão "Resumir".

### 3.4 Atalhos
Grade 2×2 (celular) ou 4 (computador), gap 10. Cada atalho é um link (mín. 96 de altura, raio 14): ícone em quadrado 36 `--bg3` · nome 15/600 · legenda 12. "Produtos" mostra a contagem de esgotados em `--wa` quando > 0.

### 3.5 Avaliações
Média em Newsreader 44/48 ("5,0") + estrelas 16 + "1 avaliação nos últimos 30 dias" · última avaliação num bloco `--bg3` (estrelas 12, pedido e cliente, texto entre aspas) · "Responder com IA" · "Ver todas" no cabeçalho.

### 3.6 Divulgue seu cardápio
Campo somente leitura com o link (fundo `--bg3`) e botão **Copiar** dentro dele (ao copiar: "Copiado" por 2 s) · abaixo, "Enviar no WhatsApp" (abre `wa.me/?text=` com o link) e "QR Code".

## 4. Estados

| Estado | Comportamento |
|---|---|
| Carregando | Esqueleto com as mesmas alturas dos blocos; o cartão verde mostra o status assim que ele chegar (é o dado mais importante) |
| Loja aberta / fechada | Ver 3.1 |
| Sem pendências | Ver 3.2 |
| Dia sem pedidos | Zeros com legenda; ticket médio "—" |
| Sem avaliações | "Ainda sem avaliações. Elas aparecem aqui depois dos primeiros pedidos." — sem nota nem estrelas |
| Erro ao carregar um bloco | Só aquele bloco mostra "Não foi possível carregar · Tentar de novo"; o resto da tela continua |
| Atualização | Fila e pendências se atualizam sozinhas (mesma fonte em tempo real da Central de pedidos) |

## 5. Componentes

Reaproveitados do Catálogo: `Button`, `StatusBadge`, `Card`, `Banner`, navegação de baixo, barra lateral e topo.
Novos nesta tela: `OperationHero` (cartão verde), `PipelineTile`, `TodoList` / `TodoRow`, `StatGrid`, `ShortcutTile`, `ReviewSummary`, `ShareLink`. Ver `VisaoGeral.tsx`.

## 6. Acessibilidade
- Toque mínimo de 44 px em tudo.
- Blocos da fila são links com `aria-label` ("Aguardando: 1").
- Texto branco sobre `#173A2F` e `#B9CEC4` sobre o mesmo fundo passam de 4,5:1.
- A animação do ponto respeita "reduzir movimento".
- Estrelas têm `role="img"` com "5 de 5 estrelas".

## 7. Checklist de QA
- [ ] Frase do cartão verde e destaque de "Aguardando" mudam conforme a fila (0, 1, vários)
- [ ] Cada bloco da fila abre a central com o filtro certo
- [ ] Cada pendência some ao ser resolvida; lista vazia mostra "Nada pendente"
- [ ] "Vender" no X-Bacon muda a disponibilidade sem sair da tela
- [ ] Loja fechada troca o cartão para "Abrir a loja agora"
- [ ] Nenhum botão flutuante cobre conteúdo no celular
- [ ] Computador: colunas quebram corretamente abaixo de ~940 px
- [ ] Modo escuro: só a classe `.dark` muda as cores
