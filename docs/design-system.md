# Design System — PedidoLocal

Direção visual: **bistrô contemporâneo**. Quente sem ser rústico, com
cara de produto profissional e não de modelo pronto. A cor marca papéis,
não fundos; a tipografia dá a personalidade; superfícies são leves, com
anel de 1 px e sombra curta em vez de borda bege.

Tokens em `src/app/globals.css` (bloco `@theme`). Os nomes antigos
(`papel`, `tinta`, `kraft`, `brand-*`, `surface-*`) continuam valendo e
apontam para os valores novos.

## 1. Cor

| Papel                     | Token                         | Valor                         | Uso                                                           |
| ------------------------- | ----------------------------- | ----------------------------- | ------------------------------------------------------------- |
| Canvas                    | `papel`, `surface-secondary`  | `#f8f6f1` / `#f6f3ee`         | Fundo das páginas                                             |
| Painel                    | `surface`, `louca`            | `#ffffff`                     | Cartões, menus, diálogos                                      |
| Embutido                  | `surface-tertiary`, `linho`   | `#efebe4`                     | Colunas do quadro, campos de número, blocos dentro de cartão  |
| Texto                     | `tinta`, `text-primary`       | `#1c1915`                     | Texto principal                                               |
| Texto secundário          | `text-secondary`              | `#5a534b`                     | Descrições                                                    |
| Texto discreto            | `text-muted`                  | `#6f665c`                     | Rótulos, metadados (5:1 sobre o canvas)                       |
| Estrutura                 | `garrafa-900` (escala 50–950) | `#173a2f`                     | Menu lateral, faixas escuras, botão `inverse`, lançador da IA |
| Ação e marca              | `brand-600` (escala 50–950)   | `#c43d0c`                     | Botão principal, link, foco. Texto branco a 5,2:1             |
| Marca (logo, pedido novo) | `pimenta`, `brand-500`        | `#d9480f`                     | Ilustração e marca. **Não** usar com texto branco pequeno     |
| Realce                    | `mostarda`, `mostarda-light`  | `#e9b44c` / `#fbf0d6`         | Destaque, agendado, fidelidade                                |
| Linhas                    | `border`, `border-strong`     | `rgb(28 25 21 / .11)` / `.20` | Divisórias e campos (translúcidas: valem em qualquer fundo)   |

Status: `success #276b43`, `warning #95580a`, `error #b42318`, `info #2a5d84`,
cada um com `-light` para fundo.

Regras:

- **Uma ação principal por tela** em `brand-600`. Ações da IA, atalhos e
  secundárias usam `outline`, `ghost` ou `inverse`.
- Colunas, contadores e cartões são **neutros**. A etapa aparece num
  ponto colorido, não no fundo.
- Um pedido atrasado tem **um** sinal: a faixa de atraso no cartão.
  Relógio, borda e título continuam neutros.

## 2. Tipografia

| Família             | Classe         | Uso                                                                                  |
| ------------------- | -------------- | ------------------------------------------------------------------------------------ |
| Newsreader          | `font-display` | Título de página (`PageHeader`), estados vazios, frase "agora" da visão geral, login |
| Schibsted Grotesk   | `font-sans`    | Toda a interface                                                                     |
| (a mesma Schibsted) | `font-mono`    | Preços e códigos: algarismos de caixa alta, sem fonte monoespaçada                   |

Escala: `text-display` 40, `text-title` 28, `text-heading` 18, corpo 14–15,
`text-label` 13, `text-caption` 12.

- `tabular-nums` só para **contadores inteiros e relógios que mudam a cada
  segundo**. Na Schibsted a vírgula e os dois-pontos tabulares ficam largos:
  preço (`R$ 24,90`) e hora (`07:45`) ficam sem `tabular-nums`.
- Pesos: 600 para títulos de seção, 700 só para número do pedido e nome
  da loja. Evite `font-extrabold`.
- Rótulos de grupo em caixa normal, nunca em caixa alta com espaçamento.

A vitrine usa a fonte que cada loja escolhe (`--store-heading-font`,
`--store-body-font`). Inter e Bricolage continuam carregadas para isso.

## 3. Superfície, raio e elevação

| Token            | Valor                                  | Uso                            |
| ---------------- | -------------------------------------- | ------------------------------ |
| `shadow-card`    | anel 1 px + sombra de 1–2 px           | Cartão em repouso              |
| `shadow-raised`  | anel + sombra de 6/16 px               | Menu, popover, hover           |
| `shadow-overlay` | anel + sombra de 18/44 px              | Diálogo, painel lateral, toast |
| `rounded-lg` 10  | Controles (botão, campo)               |                                |
| `rounded-xl` 14  | Cartões                                |                                |
| `rounded-2xl` 20 | Folhas: diálogo, gaveta, bloco "agora" |                                |

Cartão novo: `bg-surface shadow-card rounded-xl` (o componente `Card` já faz
isso). Não use mais `border border-border rounded-xl` à mão.

## 4. Densidade e toque

- Controles com 40 px no computador. Em tela de toque sobem para 44 px
  sozinhos (`pointer-coarse:min-h-11` no `Button`, `Input` e `Switch`).
- No celular o texto de campo vai a 16 px para o iOS não dar zoom.

## 5. Movimento

| Token / classe       | Duração                    | Uso                                     |
| -------------------- | -------------------------- | --------------------------------------- |
| `--ease-out`         | `cubic-bezier(.2,.8,.2,1)` | Padrão de entrada                       |
| `animate-rise`       | 320 ms                     | Entrada de cartão, pedido novo, diálogo |
| `animate-fade`       | 200 ms                     | Overlay, conteúdo de aba                |
| `active:scale-[.98]` | 150 ms                     | Resposta ao toque do botão              |

Tudo para com `prefers-reduced-motion`.

## 6. Componentes

- `Button`: `default` (ação), `outline`, `secondary`, `ghost`, `link`,
  `destructive`, `inverse` (garrafa).
- `Badge`: `default` (pimenta clara), `solid`, `secondary`, `success`,
  `warning`, `destructive`, `info`, `highlight` (mostarda), `outline`.
- `Tabs`: sublinhado, sem pílula.
- `Switch`: ligado em garrafa.
- `DropdownMenu`, `Popover`, `Tooltip` (Radix) em `components/ui`.
- `PageHeader` (título em Newsreader, `eyebrow` opcional), `SectionHeader`
  (sem ícone), `Stat` (número grande com rótulo, dentro de `<dl>`).
- `EmptyState` com `Illustration` (`ticket`, `pot`, `bag`, `plate`, `table`,
  `spill`) em vez de ícone num círculo.
- Marca da IA: `AiMark` (`features/ai/components/ai-mark.tsx`). Não use
  `Sparkles` no painel.
- Toasts (sonner) seguem os tokens: superfície branca, ícone na cor do
  status, sem `richColors`.

## 7. Tema escuro

`.theme-dark` redefine os tokens dentro de um trecho da tela; as classes do
Tailwind mudam sozinhas. A tela da cozinha (KDS) tem o botão "Modo escuro",
salvo por aparelho (`useDeviceTheme`).

## 8. Guia rápido para IA

- Superfície: `bg-surface shadow-card rounded-xl`. Fundo de página:
  `bg-surface-secondary`. Bloco embutido: `bg-surface-secondary rounded-lg`.
- Ação principal: `<Button>` (uma por tela). O resto: `variant="outline"`
  ou `"ghost"`.
- Título de página: `<PageHeader>`. Título de seção: `<SectionHeader>` ou
  `text-heading font-semibold`.
- Números: `<Stat>` ou `font-semibold tracking-[-0.02em]`. Preço sem
  `tabular-nums`.
- Estado vazio: `<EmptyState illustration="…">`.
- Nada de quadradinho colorido com ícone ao lado de título, nem de fundo
  colorido em coluna ou contador.
- Ícones lucide com traço 1,75 (global). Tamanho 16 px em botão, 20 px em
  navegação.
