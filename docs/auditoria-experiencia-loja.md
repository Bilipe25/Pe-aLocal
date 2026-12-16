# Auditoria de experiência: cardápio, painel do lojista, primeiros passos e planos

Data: 16/12/2026. Ambiente: `localhost:3000` (dev) apontando para o banco de staging. Loja usada: **Burger do Zé** (`/burger-do-ze`), conta demo do dono.

## O que foi testado na prática

**Cliente, no celular (375 × 812).** Pedido real de ponta a ponta:

- cardápio → produto → sacola → checkout em 4 etapas;
- Pix → acompanhamento ao vivo → "Pedido concluído".

**Lojista, em tablet e desktop.** O mesmo pedido #67 passou pela central de pedidos:

- aceitar → iniciar preparo → pronto → despachar;
- confirmar o Pix → concluir.

O cliente viu cada mudança de status sem recarregar a página.

**Lido no código e nas telas:**

- cadastro (`/comecar`) e assistente de configuração;
- tela de boas-vindas;
- "Minha loja", entrega e catálogo;
- "Plano e recursos" e a tela de recurso fora do plano.

**Não verificado:**

- vitrine em desktop (a emulação do painel distorceu a tela);
- som e push de pedido novo;
- PDV, KDS e mesas em uso real;
- cadastro completo com e-mail de confirmação.

> **Aviso sobre lentidão.** No dev, cada ação do lojista levou de 10 a 70 s, e houve erros de transação ("Unable to start a transaction", timeout de 5 s). Parte disso é a distância entre o dev local e o banco de staging. Parte é de arquitetura (veja L1) e precisa ser medida em produção antes de qualquer conclusão.

---

## Veredito geral

A base é sólida e já está acima da média do mercado de cardápio próprio:

- checkout guiado;
- acompanhamento ao vivo com "Pedir de novo";
- desfazer nas ações do lojista;
- bloqueio de "concluir" enquanto o Pix não é confirmado;
- assistente de configuração com simulação de pedido;
- página de plano transparente.

O que separa o produto do "impecável e que empolga" está em quatro frentes:

1. **Tempo até o primeiro valor do lojista.** A loja nasce vazia e há 9 passos manuais.
2. **Pix de verdade.** A chave é copiada à mão, sem QR nem copia e cola.
3. **Momentos de encanto.** O pedido confirmado, o primeiro pedido recebido e a loja publicada passam sem celebração.
4. **Confiabilidade percebida no painel.** Há ações lentas e erros genéricos no horário de pico.

---

## Prioridades

### P0: corrigir já (bugs visíveis ou risco de dinheiro)

**C1. Miniaturas do catálogo do painel sempre aparecem como "sem imagem"** (bug confirmado).

- [catalog-product-thumbnail.tsx:19](../src/features/catalog/components/catalog-product-thumbnail.tsx) pede `width=128`.
- A rota só aceita `96, 192, 384, 768, 1280` ([store-asset-response.ts:5](../src/server/storage/store-asset-response.ts)) e responde **400**.
- No cardápio as fotos aparecem; no painel, nenhuma.
- O lojista que acabou de subir a primeira foto acha que o upload falhou: é a pior impressão possível no primeiro dia.
- Correção: usar 96 ou 192.

**C2. O cliente escolhe a própria região de entrega e o CEP é opcional.**

- [checkout-quote.service.ts:1452](../src/server/services/checkout-quote.service.ts) só confere a faixa de CEP quando o CEP é informado.
- Sem CEP, quem mora longe pode escolher "Centro · R$ 5,00" e pagar a taxa menor.
- Proposta, que também melhora a experiência:
  1. Pedir o **CEP primeiro**.
  2. Preencher rua, bairro e cidade automaticamente.
  3. Escolher a região sozinho.
  4. Deixar a lista de regiões só como alternativa ("não sei meu CEP").

**C3. A tela do Pix mostra `Tipo de chave: PHONE`.** O enum aparece sem tradução. O certo é "Celular", "CPF/CNPJ", "E-mail" ou "Chave aleatória".

**C4. Erro de servidor ao calcular a sacola.**

- A primeira cotação (`checkout/quote?context=cart`) respondeu **500**.
- Apareceu "Ocorreu um erro interno. Tente novamente mais tarde." e o botão virou "Recalcular valores".
- Ao recalcular, funcionou.
- Investigar se é o mesmo timeout de transação. Para o cliente, é a etapa em que ele mais desiste.

**L1. As ações do lojista travam atrás das leituras periódicas (arquitetura).**

Como acontece:

- A central lê pedidos, contadores e sinais por **server actions** (`use-orders.ts`), com polling a cada 15 ou 25 s.
- O Next.js executa as server actions de cada aba **uma de cada vez**, em fila.
- Assim, "Aceitar pedido" esperou na fila por cerca de 70 s.
- "Marcar como pronto" falhou com erro genérico.
- A central inteira caiu uma vez em "Não foi possível carregar esta tela": uma contagem estourou a transação de 5 s e derrubou a página toda.

O que fazer:

- Leituras por GET (route handler) em vez de server action.
- UI otimista nas transições de status.
- Partes da tela independentes, para que uma contagem que falhe não derrube o quadro.
- Medir em produção com a latência real.

### P1: experiência do cliente (cardápio → pedido)

Pontos fortes:

- capa com logo, status "Aberta agora" e "Pronto em 30–50 min";
- chips de categoria e cards com foto;
- barra fixa "Ver sacola · R$ 29,90" e toast "Adicionado à sacola" com Desfazer;
- sugestões na sacola;
- checkout com barra de progresso e total no botão;
- revisão final clara;
- acompanhamento ao vivo, "Pedir de novo" e "Guardar meus pedidos".

Críticas:

1. **Pix sem QR e sem copia e cola.**
   - O cliente copia a chave, abre o banco, digita o valor e confere o nome.
   - Dá para gerar o **BR Code estático** (padrão EMV do Pix) com chave, nome e valor, sem Mercado Pago.
   - Com isso vêm o QR e o "Copiar código Pix", com o valor já preenchido.
   - É o maior ganho de "uau, que fácil" por esforço, e vale para o Essencial.
2. **Recarregar o checkout apaga tudo.** Ao recarregar na etapa de pagamento, o cliente volta para "Vamos identificar você" com os campos vazios. Guardar o rascunho no `sessionStorage`.
3. **A ordem das etapas cria atrito.** Celular e nome vêm antes de o cliente saber a taxa e o prazo. Sugestão: "Receber" (CEP → taxa e prazo) primeiro, identificação depois, ou as duas na mesma tela.
4. **Linha do tempo quebra palavras no celular:** "Confirma / do", "Concluid / o". Usar rótulos curtos ("Aceito", "Preparo", "Pronto", "A caminho", "Entregue") ou mostrar só o rótulo da etapa atual.
5. **Nenhum momento de celebração.** "Pedido recebido" é uma caixa bege.
   - Sugestão: animação curta (check desenhando ou mascote da loja) e vibração no celular.
   - Mensagem com o nome do cliente: "Valeu, João! O Zé já recebeu seu pedido".
   - Contagem regressiva visual da previsão.
6. **Texto livre do lojista aparece sem filtro.** "Envia Comprovante por Whatzap" saiu exatamente como foi digitado. Faltam um exemplo pronto e uma prévia no painel.
7. **O produto não vende mais.**
   - A loja demo não usa adicionais (a estrutura existe: `ProductOptionGroup`).
   - Também não tem "complete com batata + refri por R$ X" dentro do produto.
   - A demo é a vitrine comercial e deveria mostrar ponto da carne, bacon extra, combo e destaque "Mais pedido".
8. **Sobras na tela de pedido concluído.** "Atualizações ao vivo" e "Atualizar" continuam aparecendo. Também falta pedir uma avaliação rápida (1 toque, 1–5) ou "Conte ao Zé como foi".
9. **Toques de acabamento:**
   - item "voando" para a sacola;
   - contador da sacola com "pulo";
   - foto maior no produto (o topo já é bom);
   - selo "Mais pedido" e "Novo";
   - "Fecha em 40 min" quando estiver perto do horário.

### P1: recepção do pedido pelo lojista

Pontos fortes:

- colunas Novos / Em preparo / Prontos e em rota com contadores;
- etiqueta "Pix · Pendente" no card;
- desfazer em cada ação;
- confirmação antes de concluir;
- concluir exige pagamento confirmado;
- o cliente é atualizado ao vivo;
- aviso de pedidos com mais de 24 h, com "Concluir 6 pedidos já entregues".

Críticas:

1. **Erros genéricos no meio do rush.** "Ocorreu um erro interno. Tente novamente mais tarde." não diz o que falhou nem oferece outra tentativa. Exemplo melhor: "Não deu para marcar #67 como pronto. [Tentar de novo]".
2. **Tempo ambíguo no celular.** O card mostra "01:29" (minutos:segundos), que parece hora. No desktop aparece "há 2 min". Usar o mesmo nos dois.
3. **No celular, tocar no card não abre o pedido.** Só o ícone de olho abre. O card inteiro deveria ser tocável.
4. **Detalhe do pedido com dois botões principais.**
   - "Aceitar pedido" (laranja) e "Confirmar pagamento" (azul) disputam a atenção.
   - O diálogo de pagamento não mostra **quanto** nem **como**. Deveria dizer "Confirmar R$ 54,90 recebidos via Pix?".
   - Isso evita confirmar o pedido errado.
5. **Depois de aceitar no celular,** a tela fica em "Novos · Tudo em dia". Seguir para a aba "Preparo" ou mostrar "Movido para Preparo →".
6. **Ícone de impressora no detalhe do pedido,** embora "Impressão / comandas" esteja desligado em todos os planos. Confirmar o que ele faz (impressão do navegador?) e deixar o rótulo claro.
7. **Encanto do lojista.** O primeiro pedido da vida da loja deveria ser um evento: tela cheia "Seu primeiro pedido chegou!", som próprio e dica de como aceitar. Hoje ele chega igual ao centésimo.
8. **Console:** aviso de _hydration mismatch_ no painel. Não aparece para o usuário, mas convém limpar.

### P1: primeiros passos do lojista

Pontos fortes:

- `/comecar` limpo, em 2 etapas, "30 dias grátis, sem cartão" e plano já escolhido pela URL (`?plano=`);
- boas-vindas personalizadas ("João, sua loja foi criada!");
- assistente com progresso;
- "Ensaie seu primeiro pedido";
- cartão de divulgação com QR e WhatsApp.

Críticas:

1. **A loja nasce vazia.**
   - O cadastro não cria nenhuma categoria nem produto.
   - Já existe conteúdo por segmento (`src/content/segments.ts`: hamburgueria, pizzaria, açaí…).
   - Proposta: na etapa 1, perguntar "Qual é o seu tipo de negócio?" e criar um **cardápio de exemplo editável** (categorias, 3 a 5 produtos com fotos genéricas, adicionais típicos).
   - O lojista troca nomes e preços em vez de começar do zero.
   - É o que mais encurta o caminho de "criei a conta" até "recebi o primeiro pedido".
2. **9 passos é muito para o primeiro dia.** Vários poderiam vir prontos e editáveis:
   - horário padrão (ter–dom 18h–23h);
   - formas de pagamento (Pix + dinheiro + cartão na entrega);
   - retirada ligada;
   - cores tiradas do logo.
   - Meta: "loja no ar em 10 minutos", com só 3 passos obrigatórios: nome e WhatsApp, cardápio, entrega ou retirada.
3. **Três contadores de progresso diferentes:**
   - boas-vindas: "X de N etapas essenciais";
   - faixa: "Continue a configuração · X de 9";
   - cartão da visão geral: "X/3".
   - Usar um só número em todo lugar.
4. **Barra de progresso das boas-vindas.** Ela pinta os primeiros N segmentos pela _quantidade_ feita, não pelos passos que foram feitos ([store-welcome.tsx](../src/features/stores/components/store-welcome.tsx)).
5. **"Área de entrega: Faixas de CEP"** é difícil para quem nunca pensou em faixa de CEP. Oferecer "lista de bairros" ou "raio em km a partir do endereço". O CEP continua sendo usado por trás (e resolve o C2).
6. **A tela de login não tem "Criar minha loja grátis".** Só tem "Preciso de acesso à loja". Quem chega pelo login, vindo de um link antigo, não acha o cadastro.
7. **Confirmação de e-mail antes de entrar** é o ponto clássico de desistência. Avaliar deixar o lojista entrar já e confirmar depois (bloqueando só publicar ou abrir a loja).
8. **Publicar a loja sem celebração.** Ao abrir pela primeira vez, mostrar "Sua loja está no ar! 🎉" com o link, o QR e "Mandar para 5 clientes no WhatsApp".

### P1: planos (Essencial R$ 30 · Profissional R$ 40 · Completo R$ 50)

|                                                               | Essencial      | Profissional     | Completo          |
| ------------------------------------------------------------- | -------------- | ---------------- | ----------------- |
| Cardápio, pedidos, cupons, regiões, agendamento, notificações | ✓              | ✓                | ✓                 |
| Imagens / armazenamento / banners                             | 25 / 50 MB / 5 | 60 / 150 MB / 10 | 150 / 500 MB / 20 |
| PDV, KDS (cozinha), mesas com QR                              | —              | ✓                | ✓                 |
| Pix automático (Mercado Pago)                                 | —              | ✓*               | ✓*                |
| Combos e promoções, banners com data                          | —              | ✓                | ✓                 |
| Relatórios avançados, alerta de pedido parado                 | —              | ✓                | ✓                 |
| Domínio próprio, sem marca PedidoLocal                        | —              | —                | ✓                 |
| Conta do cliente, fidelidade, relacionamento                  | —              | —                | ✓                 |
| Impressão / comandas                                          | —              | —                | —                 |

\* Depende do ambiente. No dev, aparece "Em breve". A landing e `/para/*` vendem "Pix automático" como destaque do Profissional, então confirmar que o rollout do Mercado Pago está ligado em produção antes de vender.

Críticas:

1. **Não dá para trocar de plano sozinho.**
   - A página de plano e a tela de recurso fora do plano dizem "fale com o suporte".
   - Como o próprio cadastro já é self-service, o upgrade também deveria ser: botão "Mudar para Profissional", que nesta fase pode abrir o WhatsApp do suporte já com a mensagem pronta.
2. **Recursos de outros planos somem do menu** (`hidden` em [dashboard-shell.tsx](../src/components/dashboard/dashboard-shell.tsx)).
   - O lojista do Essencial nunca descobre que existe Cozinha, PDV ou Fidelidade.
   - Mostrar com cadeado e selo "Profissional", abrindo a tela de recurso fora do plano com prévia (imagem ou GIF) e preço.
3. **"Disponíveis em outros planos" não diz qual plano nem quanto custa.** Acrescentar "no Profissional · +R$ 10/mês".
4. **Jargão interno visível ao lojista:**
   - "Clientes V1";
   - "Recompra e conveniência V2";
   - "SLA operacional";
   - "KDS".
   - Trocar por benefícios: "Clientes que voltam", "Pedir de novo com 1 toque", "Alerta de pedido esquecido", "Tela da cozinha".
5. **Combos e promoções no Profissional.** Promoção simples ("X-Bacon de R$ 29,90 por R$ 24,90") é o primeiro recurso que uma hamburgueria quer usar. Considerar levar a promoção simples ao Essencial e deixar combos no Profissional.
6. **Loja demo aparece como "Personalizado".** Na demonstração comercial, deixar a loja exatamente em um plano (Completo) para mostrar tudo.
7. **Teste grátis.** O teste dá acesso ao plano escolhido. Considerar dar o **Completo durante os 30 dias** e pedir a escolha no fim ("veja o que você perderia"). É a forma mais comum de aumentar a conversão para planos maiores.

---

## Ordem sugerida de execução

1. **C1** (miniaturas), **C3** (PHONE) e a quebra de palavras na linha do tempo: correções pequenas.
2. **C2** (CEP primeiro, com preenchimento automático) e o rascunho do checkout no `sessionStorage`.
3. **Pix com QR e copia e cola** (BR Code estático).
4. **L1** (leituras por GET, UI otimista, falhas isoladas) e mensagens de erro com "Tentar de novo".
5. **Cardápio de exemplo por segmento** no cadastro e menos passos obrigatórios.
6. **Upsell dentro do produto**: itens com cadeado no menu, botão de upgrade e textos sem jargão.
7. **Momentos de encanto:**
   - pedido confirmado (cliente);
   - primeiro pedido (lojista);
   - loja publicada.
8. **Loja demo caprichada**: adicionais, combo, selos e plano Completo.
