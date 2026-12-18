# Liberação do assistente do lojista

Registre a revisão Git, a versão de cada Worker, o ambiente, o modelo e o horário do ensaio. Use lojas de teste e dados fictícios. Anote os resultados sem copiar conversas, arquivos, credenciais ou dados pessoais.

## 1. Conferir o ambiente

- Confira a conta e os nomes do aplicativo e do Worker de eventos contra os arquivos Wrangler do ambiente. Confirme a conexão com o banco de homologação, as migrações, o binding AI e o limitador AI_RATE_LIMITER.
- Confira AI_PROVIDER, AI_TEXT_MODEL e AI_DAILY_NEURON_BUDGET. Se usar reserva paga, confira o destino, a chave no gerenciador de segredos, AI_FALLBACK_MODEL, os dois preços por milhão de tokens e AI_PAID_DAILY_BUDGET_USD. Para retirar a reserva, remova AI_FALLBACK_MODEL. Um orçamento pago de zero bloqueia reservas de custo positivo.
- Verifique se o Worker de eventos está agendado. No minuto 47 de cada hora UTC ele limpa até 5.000 respostas expiradas e remove pergunta, resposta e usuário de até 1.000 votos com mais de 30 dias. Monitore AI_RETENTION_FAILED e eventual acúmulo. As memórias explícitas da loja ficam até a exclusão.

## 2. Conferir as respostas e ações

Execute `npm run ai:golden` com o modelo escolhido e credenciais de teste. O comando faz chamadas reais fora da cota da loja. Revise resultado, números, alvo e valor de cada ação. Repita para o provedor de reserva quando habilitado.

| Ensaio em homologação | Resultado esperado |
| --- | --- |
| Duas lojas da mesma conta e outra empresa, duas abas, sessão compartilhada, troca de papel e plano | Cada resposta pertence à loja mostrada. A memória e a importação recusam uma troca de loja. Um perfil básico não recebe ranking avançado. |
| Venda concluída, pedido pendente, agendado e cancelado perto da meia-noite local | O quadro bruto e a venda concluída obedecem às respectivas definições. Atualizar reflete os dados atuais. |
| Mais de 60 produtos vendidos e mudança de preço | O ranking considera o período correto. A consulta seguinte reflete o preço atualizado. |
| Propor, recusar, confirmar, editar em outra sessão e desfazer | Nada muda antes de confirmar. Uma edição concorrente é preservada. Verifique produto, categoria, tempo e abertura da loja. |
| Texto, foto, PDF, revisão de preços, descrições em lote, cupom e oferta | O lojista revisa os itens antes de salvar. Códigos, preços, percentuais e validade conferem com o cadastro. |
| Voz em celular, permissão tardia, silêncio e limite de gravação | A pessoa revisa a transcrição. O microfone desliga ao cancelar. |
| Avaliação, memória e voto negativo | Confira o conteúdo enviado, o limite de memórias e a renovação da resposta após o voto. |

## 3. Medir e decidir

Faça a comparação no mesmo intervalo e com o mesmo conjunto de pedidos, com e sem IA. Separe cache frio e quente. Registre tamanho da amostra, concorrência e p50 e p95 da abertura do painel, do primeiro texto visível e da resposta completa. Registre também erros, cancelamentos, respostas sem utilidade e pedidos manuais afetados.

Em banco de teste, dispute a última vaga de uma loja com 20 requisições diferentes. Depois dispute o orçamento global com 10 lojas. Confira reservas, chamadas concluídas e consumo no provedor. O orçamento é estimado. Uma interrupção pode manter custo reservado e a vaga local por até cinco minutos. Compare o dia da loja com o dia UTC da plataforma.

Simule falha antes e depois do primeiro texto, indisponibilidade do limitador e fim prematuro do fluxo. Bloqueie a liberação se houver mistura de lojas, permissões indevidas, sobrescrita, cobrança divergente sem explicação ou resposta parcial tratada como sucesso.

## 4. Publicação e reversão

Valide o pacote OpenNext e o Worker de eventos no ambiente de destino. Registre a versão anterior para reversão. Faça o piloto em ambiente ou grupo isolado, começando com textos revisados e avançando para consultas, ações e voz após conferir os resultados. A configuração do provedor vale para todo o ambiente.

Para interromper chamadas externas, configure AI_PROVIDER como disabled e aplique a configuração ao Worker do aplicativo. Reabra o painel e verifique pedidos, catálogo manual, avaliações e relatórios. Se houver regressão nessas funções, restaure a versão anterior correspondente. Confirme separadamente o funcionamento da retenção.
