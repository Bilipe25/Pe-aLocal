# Impressão de comandas

## O que a loja vê

- **Botão Imprimir**, em cada pedido: todos os planos, também reimprime.
- **Automática**: Profissional e Completo (`orderPrintingEnabled`). Dono ou gerente liga em Minha loja → Impressão de comandas e escolhe o computador que imprime.
- **Papel de CANCELADO**: sai quando um pedido já impresso é cancelado, com a automática ligada.
- **REIMPRESSÃO**: a segunda cópia de uma via sai marcada, também no PDV.
- **Histórico**: os detalhes do pedido mostram o que saiu, quando e quantas vezes.
- **Aviso no celular**: se o computador que imprime parar com pedido esperando, os aparelhos que recebem novos pedidos são avisados.
- **Conferir impressão**, na Central de pedidos: vias que não saíram ou que ninguém confirmou.

## Regras

- As duas vias saem quando a loja aceita o pedido. Agendado sai 1 hora antes do horário, ou quando o preparo começa.
- Uma linha em `order_print_jobs` por pedido e via (chave única) é o que impede papel repetido. Desfazer e aceitar de novo não reimprime.
- Só o computador escolhido (`stationId`, guardado no navegador) recebe pedidos, e uma aba só (Web Locks).
- Computador desligado: ao voltar, imprime os últimos 30 minutos. O mais antigo vira aviso.
- Reservada e sem confirmação por 2 minutos vira aviso; nunca sai de novo sozinha.
- O PDV reserva a via da cozinha antes de imprimir a própria comanda, para as duas impressões não se repetirem.
- Imprimir pelo botão também conta: a automática não repete. Antes do aceite não conta, porque a comanda de verdade ainda vai sair.
- O papel de cancelado passa na frente da fila. Depois de 30 minutos vira aviso na tela; depois de 3 horas, some.
- O aviso no celular sai uma vez por parada e se repete a cada 2 horas enquanto continuar parada. Exige `MERCHANT_WEB_PUSH_ENABLED` e roda a cada minuto no worker `order-events`.
- Letra maior e margem extra ficam guardadas em cada computador, não na loja.
- Ligar a impressão, ou pedir uma via a mais, não imprime pedidos aceitos antes disso.

## Preparar o computador (Windows)

Em Minha loja → Impressão de comandas:

1. Escolher a largura do papel.
2. Imprimir o teste e responder se saiu certo. Se cortou ou a letra ficou pequena, a tela corrige e imprime de novo. Se abriu uma janela, ela mostra como criar o atalho que imprime direto (`--kiosk-printing`).
3. Dar um nome ao computador e tocar em "Ligar neste computador".

O atalho abre um Chrome separado: o passo 3, e o ajuste de letra e margem, precisam ser feitos nele. O painel pode ficar em segundo plano, mas o computador não pode suspender.

## Limites

- "Impressa" quer dizer que o navegador entregou a folha. Sem papel ou com a impressora desligada, o sistema não fica sabendo.
- Limpar os dados do navegador apaga a escolha: basta tocar em "Imprimir neste computador".

## Publicar

Aplicar `20261227120000_order_auto_printing` e `20261228120000_order_print_reliability` **antes** do deploy, e publicar também o worker `order-events`, que manda o aviso no celular. A primeira cria as duas tabelas e liga o recurso nas lojas do Profissional e do Completo. Entre a migration e o deploy, essas lojas aparecem como "Personalizado" no admin; volta ao normal com a versão nova. Para desligar em uma loja: `orderPrintingEnabled=false`; o botão continua.
