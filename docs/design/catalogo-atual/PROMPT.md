# Prompt: novo visual do Catálogo do painel do lojista — PedidoLocal

> Cole este texto junto com as imagens das pastas `mobile/` e `desktop/`.

---

Você é designer de produto. Quero um **novo visual para a área de Catálogo do painel do lojista** do PedidoLocal. Nas imagens anexas estão as telas **reais e atuais**: elas foram capturadas do sistema funcionando, com os dados de demonstração da loja "Burger do Zé". Analise cada uma, aponte o que atrapalha e proponha telas novas que **caibam no nosso projeto como ele é**. Não quero um conceito genérico de app de delivery.

## O que é o PedidoLocal

- SaaS brasileiro de **cardápio digital e pedidos sem comissão** para lanchonetes, pizzarias, açaí, restaurantes e bares.
- O cliente final pede pelo cardápio público. O **lojista** usa este painel para receber pedidos, operar o PDV e a cozinha, e manter o cardápio.
- **Quem usa o Catálogo:** o dono da loja, ou um funcionário, quase sempre **pelo celular e no meio do expediente**. Está com pressa, muitas vezes com uma mão só, e o cliente está esperando.
- **Tarefas mais frequentes, em ordem:**
  1. marcar um produto como esgotado e depois voltar a vender;
  2. mudar um preço;
  3. achar um produto pelo nome;
  4. cadastrar um produto novo numa categoria;
  5. ajustar adicionais, como "bacon extra +R$ 4";
  6. organizar a ordem e as categorias, o que acontece raramente.

## Telas anexas

| Arquivo | Tela |
|---|---|
| `01-produtos` | Lista de produtos agrupada por categoria (tela principal do Catálogo) |
| `02-categorias` | Lista de categorias (página própria) |
| `03-categoria-produtos` | Categoria aberta, aba Produtos (ordem no cardápio) |
| `04-categoria-detalhes` | Categoria aberta, aba Informações (nome, descrição, foto) |
| `05-nova-categoria-modelos` | Nova categoria: escolher um modelo (Lanches, Pizzas, Bebidas…) |
| `06-nova-categoria-form` | Nova categoria a partir do modelo "Bebidas" |
| `07-editar-produto` | Página de detalhes/edição do produto, com grupos de adicionais |
| `08-novo-produto` | Cadastro de produto |
| `09-arquivados` | Itens arquivados (restaurar) |
| `10-menu-ferramentas` | Menu Ferramentas (reajuste em lote, importar, modelos) |
| `11-menu-ia` | Menu da IA (importar cardápio por foto, escrever descrições) |
| `12-menu-categoria` | Menu ⋯ da categoria (editar, reajustar preços, esgotar tudo, duplicar, arquivar) |
| `13-busca-sem-resultado` | Busca sem resultado |
| `14-produtos-rolado` | Lista de produtos depois de rolar |

- Celular (390×844): `-tela` mostra só o que aparece sem rolar, e `-inteira` mostra a página toda.
- Computador: telas de 1440 px de largura.

## O que já sabemos que está ruim

- **Topo pesado no celular.** Título, descrição, dois botões, busca, Ferramentas, IA, chips e resumo ocupam mais da metade da tela. Sem rolar, quase não aparece produto.
- **"Em estoque" parece etiqueta, não botão.** Não dá para saber que é clicável, e é a ação mais usada.
- **Ações repetidas:** "Nova categoria" aparece em 3 lugares e a IA em 2. No celular, o botão flutuante da IA fica por cima dos produtos.
- **O cabeçalho de cada categoria** junta botão "+ Produto", interruptor sem legenda e ⋯. No celular o nome quebra ("Hambúrgue / res").
- **O lápis do preço é pequeno demais para o dedo.**
- **A página de edição do produto é longa demais:** dados, foto, disponibilidade, etiquetas, interruptores e adicionais numa coluna só, com botões de salvar no meio.
- **No computador,** a busca usa só metade da largura.

## O que quero receber

1. Uma análise curta, tela por tela: o que manter, o que tirar e o que juntar.
2. As telas novas, **no celular primeiro (390×844)** e depois no computador (1440 de largura):
   - lista de produtos: estado normal, filtro "Esgotados", busca e busca sem resultado;
   - edição rápida de um produto (preço e disponibilidade) sem sair da lista;
   - página completa do produto (detalhes e adicionais);
   - lista de categorias e categoria aberta;
   - nova categoria (modelos e formulário).
3. Os estados que importam: carregando, vazio (loja sem produtos), item esgotado, item pausado, categoria oculta, categoria com horário (ex.: "Das 6h às 11h") e sem permissão (funcionário que só pode mudar a disponibilidade).

## Regras do projeto (obrigatórias)

### Identidade visual

Use as **nossas** cores e fontes, que já estão no sistema:

- **Fontes:**
  - **Newsreader** (serifada) para títulos de página, como "Produtos";
  - **Schibsted Grotesk** para todo o resto.
- **Laranja da marca** (ações principais): `#D9480F` / `#C43D0C`. Hover e texto: `#A2320B`. Fundos suaves: `#FDF3EE` e `#FBE4D8`.
- **Verde escuro** da barra lateral e de destaques: `#173A2F`.
- **Fundos:**
  - página `#F6F3EE` (creme);
  - cartões `#FFFFFF`;
  - fundo terciário `#EFEBE4`.
- **Texto:** `#1C1915` (principal), `#5A534B` (secundário), `#6F665C` (apagado).
- **Bordas:** preto com 11% de opacidade.
- **Status:**

  | Status | Cor | Fundo |
  |---|---|---|
  | sucesso | `#276B43` | `#E7F3EC` |
  | aviso / esgotado | `#95580A` | `#FBF0D6` |
  | erro | `#B42318` | `#FDECEA` |
  | informação | `#2A5D84` | `#E5EEF5` |

- **Raios:** 6, 8, 10 e 14 px, além de pílula.
- **Existe modo escuro.** A proposta precisa funcionar nele também, com as mesmas funções de cor.

### A estrutura do painel que fica

- **Celular:** a barra de baixo (Início · Pedidos · Catálogo · Loja · Mais) e o topo com o nome da loja e o status "Aberta" continuam.
- **Computador:** a barra lateral continua, com os grupos:
  - Operação;
  - **Catálogo** (Produtos, Categorias);
  - Marketing;
  - Gestão.

### Os dados que existem

**Não podemos mudar o banco de dados agora.** Desenhe só com o que já existe.

**Produto**
- Nome, descrição, foto, categoria, preço.
- Disponibilidade, que tem três estados:
  - **À venda**;
  - **Esgotado**: continua no cardápio com o aviso, mas não dá para pedir;
  - **Pausado/oculto**: some do cardápio.
- Destaque, "aceita observações", etiquetas (vegano, vegetariano, sem glúten, sem lactose, picante) e "serve quantas pessoas".
- Grupos de adicionais (mínimo e máximo de escolhas, opções com preço, opção disponível ou esgotada), ordem no cardápio, arquivar e restaurar.
- **Não existe "Esgotado só hoje"** nem estoque em quantidade. Não desenhe esses dois.

**Categoria**
- Nome, descrição e foto.
- Visível ou oculta.
- Dias e horário em que aparece (ex.: só de segunda a sexta, das 17h às 20h).
- Ordem.
- Ações em lote: reajustar preços, esgotar todos e voltar a vender, duplicar com os produtos, arquivar.

**Já existe e deve ter lugar na proposta**
- Busca.
- Organizar a ordem, com setas ou arrastando pela alça.
- Ferramentas: reajuste de preço em lote, importar planilha, aplicar modelo de cardápio.
- IA: importar o cardápio por foto e escrever descrições.
- Arquivados.
- Aviso de "ajustes necessários" (ex.: produto sem foto, categoria vazia).

### Permissões

- O **dono** vê tudo.
- O **funcionário** pode ter só a permissão de **mudar a disponibilidade**. Para ele, a lista precisa funcionar sem edição de preço, sem ⋯ de edição e sem "Novo produto".

### Acessibilidade e uso real

- Toda área de toque com pelo menos **44 px**.
- Contraste de texto 4,5:1.
- Esgotado e à venda precisam se distinguir pela palavra e pela posição, não só pela cor.
- Interruptor com legenda escrita ("À venda" / "Esgotado") e pelo menos um **sem texto apagado** abaixo de 4,5:1.
- Funciona com uma mão: as ações principais ficam na metade de baixo da tela.

### O que evitar

- Não copie o visual de concorrentes como iFood, Anota AI ou Goomer. Quero uma identidade nossa.
- Nada de gradientes decorativos, emojis como ícones ou cartões com borda colorida só de um lado.
- Ícones de traço fino e consistentes. Hoje usamos o Lucide.
- Não invente produtos, números ou funções que não estão nas telas. Use os dados da loja de demonstração: X-Burguer Clássico R$ 24,90, X-Salada R$ 20,00, X-Bacon R$ 29,90 (esgotado), Batata Frita R$ 10,00, Coca-Cola 350ml R$ 5,00, Suco Natural 500ml R$ 8,00, nas categorias Hambúrgueres, Porções e Bebidas.

## Como vou usar o resultado

Um desenvolvedor vai implementar as suas telas em Next.js + Tailwind, reaproveitando os componentes que já existem (botões, menus, diálogos, interruptores). Então:

- mostre os espaçamentos e tamanhos de forma consistente;
- diga quais componentes se repetem;
- para cada tela, escreva 2 ou 3 linhas explicando a decisão.
