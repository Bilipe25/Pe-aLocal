---
target: Cardápio, sacola, finalização e acompanhamento do pedido no celular
total_score: 26
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 4
timestamp: 2026-12-23T03-40-04Z
slug: src-app-storeslug-tabs-catalog-page-tsx
---
Method: dual-agent (A: /root/design · B: /root/detector)

# Cardápio e pedido no celular · 26/40, aceitável

A sacola abre rápido. A maior perda de tempo acontece ao voltar dela para a finalização. Em 360 e 375 px, cinco campos preenchidos voltaram vazios. Em 360 px, a segunda abertura da finalização levou só 181 ms, mas exigiu digitar tudo de novo.

[Ver as 20 capturas comentadas](C:/Users/netes/.codex/visualizations/2026/12/23/01a2a0f0-73f9-7ba3-9dad-659157f7cce6/cardapio-mobile.html)

## Identidade e experiência

O pedido tem cara de comércio de bairro quando fala do ponto da carne, do troco e de buscar no balcão. A loja de demonstração sem fotos perde identidade na lista, onde três lanches têm a mesma inicial “X”. A abertura, o prazo e o mínimo geram confiança. A dúvida aparece quando a pessoa precisa escolher uma região e volta a aparecer antes de enviar, com o pagamento fora da tela.

| Heurística | Nota | Evidência |
|---|---:|---|
| Visibilidade do estado | 3 | O total acompanha o pedido. Há erros que a barra fixa não explica. |
| Linguagem familiar | 3 | “Bairros próximos” exige estimar distância. |
| Controle e liberdade | 2 | Voltar à sacola apaga o preenchimento. |
| Consistência | 2 | O mesmo “+” adiciona ou abre opções. |
| Prevenção de erros | 2 | É possível enviar sem perceber o Pix selecionado. |
| Reconhecimento | 2 | O preço substitui a palavra “Sacola”. |
| Flexibilidade e eficiência | 3 | Busca, adição rápida e finalização em uma página. |
| Estética e simplicidade | 3 | Boa hierarquia, com contraste baixo em controles. |
| Recuperação de erros | 2 | A falha de rede mostra “Failed to fetch” e ações concorrentes. |
| Ajuda contextual | 4 | O fluxo explica taxa, mínimo, uso do WhatsApp, troco e etapas do Pix. |
| **Total** | **26/40** | **Aceitável** |

## O que preservar

- A adição direta de bebidas e o contador no próprio cardápio.
- A ação fixa que muda para “Escolher o bairro” ou mostra quanto falta para o mínimo.
- A confirmação com valor, modalidade e prazo. Na entrega com adicional e cupom, os R$ 31,01 conferiram da sacola ao acompanhamento.

## Prioridades

1. **P1 · Preservar a compra ao voltar.** Nome, WhatsApp, CEP, rua e número somem mesmo sem editar a sacola. Manter os dados em memória durante a compra, limpar ao concluir ou trocar de cliente e deixar o salvamento permanente opcional. Ver src/components/storefront/checkout-form.tsx linhas 349–376 e 627–670 e src/lib/checkout/checkout-draft.ts linhas 9–20. `$impeccable harden`
2. **P1 · Mostrar como a pessoa vai pagar.** No celular de 700 px de altura com agendamento, o botão começou em 609 px e o Pix pré-selecionado em 1.104 px. Exibir “Enviar pedido com Pix” e um atalho para trocar. Se houver agendamento, repetir o horário junto ao total. Ver checkout-form.tsx linha 346 e checkout-one-page.tsx linhas 350–372 e 1026–1063. `$impeccable clarify`
3. **P1 · Tornar a sacola legível.** O contraste entre branco e laranja #f97316 foi de 2,8 para 1 na categoria e no acesso à sacola. Usar o tom escuro do botão “Continuar”, manter o nome “Sacola” visível e testar as cores por loja. Ver storefront-bottom-nav.tsx linhas 98–108, category-nav.tsx linha 121, globals.css linhas 5763 e 7887–7919 e src/features/customization/theme.ts. `$impeccable adapt`
4. **P1 · Recuperar a cotação com uma ação.** Ao simular perda de rede, apareceram “Failed to fetch”, “Tentar novamente” e “Recalcular valores”. Usar “Sua sacola está salva. Não conseguimos atualizar o total” e uma única ação “Tentar novamente”. Deixar sugestões em segundo plano. Ver src/hooks/use-cart-quote.ts linha 140 e cart-view.tsx linhas 897–900 e 985. `$impeccable harden`
5. **P2 · Pedir o CEP uma vez.** O cliente escolhe uma faixa de distância e depois precisa validar o CEP. Oferecer o CEP na sacola para localizar a região, mostrar a taxa e reaproveitar o dado. Preservar a escolha manual. Ver cart-fulfillment-section.tsx linhas 187–214 e checkout-one-page.tsx linhas 635–692. `$impeccable distill`

## Velocidade observada

| Do toque até aparecer o elemento | 390 × 844 local, 3 percursos | 360 × 700 limitado, 1 percurso |
|---|---:|---:|
| Janela do produto | 87–117 ms | 498 ms |
| Atualização da aba da sacola | 35–57 ms | 216 ms |
| Itens da sacola | 41–92 ms | 225 ms |
| Título “Pagamento” na finalização | 85–118 ms | 662 ms |

Na simulação com CPU 4× mais lenta, 4 Mbps de download, 1,5 Mbps de upload e 150 ms de latência, a primeira abertura do produto e a transição para finalizar merecem atenção. A comparação inclui tempos diferentes entre escolher a modalidade e continuar. São amostras locais de pointerup até o elemento ocupar espaço na tela. O tempo de uso completo em celulares reais ainda precisa ser medido.

## Caminhos e limitações

Foram criados quatro pedidos locais com dados fictícios. Retirada em dinheiro com correção de troco, entrega no cartão com CEP e cupom e entrega agendada chegaram à confirmação. O Pix manual chegou ao QR Code. “Já paguei” não pôde ser validado sem o serviço da Cloudflare. As atualizações de Pix informado, retirada, entrega e cancelamento foram simuladas. Não houve cobrança, envio à loja real ou validação de pagamento automático.

**Carga mental moderada, com 3 de 8 pontos de atenção.** São seis campos de endereço à vista, três opcionais expostos e necessidade de lembrar o pagamento. O seletor de agendamento também oferece dezenas de horários quando aberto.

- Casey, com uma mão, perde o rótulo da sacola.
- Jordan, na primeira compra, pode enviar por Pix sem perceber.
- Riley, ao voltar para acrescentar uma bebida, precisa preencher os dados novamente.

**Detalhes menores.** Diferenciar “Opções” do “+” imediato, antecipar “Escolha o ponto” e ajustar o limite “0 de 5” quando só existem três adicionais. No troco inválido, repetir a orientação junto ao botão de envio.

**Detector.** Nenhum alerta estático em 66 arquivos TSX. No navegador, 28 ocorrências em 14 grupos, com repetições nas quatro telas. O contraste foi confirmado. Fundo creme, Inter e repetição do total na retirada não justificam mudanças por si só. O “grátis” foi medido sobre o fundo errado. Gradiente, brilho, hierarquia e transição sem impacto comprovado.

## Questões de projeto

Quanto tempo se ganha se o cliente puder voltar à sacola sem redigitar? O CEP pode resolver a taxa em uma única entrada? O que precisa aparecer no último toque para que o cliente reconheça o método e o horário escolhidos?
