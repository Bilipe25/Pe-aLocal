# Operação de entregas por loja

## Antes de publicar

A chave é CourierProgram.enabled. Sem registro ou com false, a operação antiga continua disponível. O valor por entrega fica desativado com fee nulo. A loja seleciona os vínculos em Minha loja → Equipe → Acertos de entregadores. Use uma loja piloto sem entregas atribuídas em andamento. Os entregadores precisam abrir turno antes de aparecer na seleção da loja.

1. Obtenha autorização antes de aplicar a migration em staging ou produção e antes de publicar. Para produção, confirme o identificador e a hora do backup, a possibilidade de restauração e as versões anteriores do painel e do Worker.
2. Aplique a migration aditiva 20270103120000_courier_operations. Garanta que o banco tenha as migrations legadas, inclusive o gatilho orders_assign_order_number. Somente gerar o esquema Prisma não instala os gatilhos.
3. Atualize o Worker de eventos e a aplicação com a chave desligada. Confira o agendamento por minuto, o processamento da fila de eventos e o canal privado. As opções de Web Push continuam independentes e desligadas em produção. Não ative sem autorização específica.
4. Confira o painel de uma loja sem entregador. Depois habilite apenas a loja piloto. Instale a nova versão do Service Worker antes do teste sem rede. Não habilite entregadores que ainda tenham corridas em uma loja usando o fluxo antigo.
5. Monitore erros COURIER_RETRY, COURIER_FINALIZE, pendências vencidas em CourierStop.dueAt, incidentes sem resolução e turnos aguardando conferência.

## Conferência no celular

- Abra dois usuários da mesma loja. Informe R$ 100 de troco para o primeiro e zero para o segundo. Dispute o mesmo pedido. Confira a mensagem do segundo e tente atribuir pela loja.
- Leve dois pedidos, mude a ordem, abra mapa e contatos. Verifique que a cozinha mostra somente número, bairro e tempo.
- Receba R$ 100 em um pedido de R$ 56,90. Confira o troco de R$ 43,10. Desfaça antes dos dez segundos e confirme novamente. Confira o acompanhamento e a avaliação em outro aparelho. Feche o aplicativo em uma segunda tentativa e confira o processamento no próximo ciclo do Worker.
- Teste cartão, troca de forma, Pix manual confirmado na conta e Pix online. Um pedido pago não deve solicitar cobrança. Ao concluir pela loja, teste os dois destinos do dinheiro.
- Com a rota aberta, ative o modo avião. Registre uma entrega e uma ocorrência. Recarregue na mesma aba. Reconecte e confira a ordem, as recusas e a ausência de duplicação. A tela de contingência usa apenas a rota salva na aba identificada, com validade de 12 horas desde a última atualização. O envio precisa da aplicação aberta com sessão válida.
- Teste cancelamento, troca, retorno, nova tentativa e pausa do acesso. Confirme a ausência de telefone e endereço nas respostas de histórico e no armazenamento local após concluir e sair.
- Encerre após meia-noite. Para apenas uma entrega em dinheiro de R$ 56,90, o esperado é R$ 156,90. Informe R$ 150, explique a falta de R$ 6,90 e faça uma correção separada. Confira que a receita permanece a mesma e o ganho fica separado.

## Voltar à versão anterior

Interrompa novas saídas na piloto, reconecte os aparelhos e confira as filas locais. Resolva ocorrências e conclusões pendentes, confira os recebimentos e acerte cada turno. Desative a chave na Equipe. Verifique o despacho convencional antes de restaurar as versões anteriores da aplicação e do Worker. Preserve as tabelas e históricos. Não reaplique pagamentos nem desconte ganhos do caixa. Se houver divergência, suspenda o acerto e investigue os eventos do pedido antes de qualquer correção.
