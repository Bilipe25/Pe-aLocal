# Impressão de comandas

## O que a loja vê

- **Botão Imprimir**, em cada pedido: todos os planos, também reimprime.
- **Automática**: Profissional e Completo (`orderPrintingEnabled`). Dono ou gerente liga em Minha loja → Impressão de comandas e escolhe o computador que imprime.
- **Conferir impressão**, na Central de pedidos: vias que não saíram ou que ninguém confirmou.

## Regras

- As duas vias saem quando a loja aceita o pedido. Agendado sai 1 hora antes do horário, ou quando o preparo começa.
- Uma linha em `order_print_jobs` por pedido e via (chave única) é o que impede papel repetido. Desfazer e aceitar de novo não reimprime.
- Só o computador escolhido (`stationId`, guardado no navegador) recebe pedidos, e uma aba só (Web Locks).
- Computador desligado: ao voltar, imprime os últimos 30 minutos. O mais antigo vira aviso.
- Reservada e sem confirmação por 2 minutos vira aviso; nunca sai de novo sozinha.
- O PDV reserva a via da cozinha antes de imprimir a própria comanda, para as duas impressões não se repetirem.
- Ligar a impressão, ou pedir uma via a mais, não imprime pedidos aceitos antes disso.

## Preparar o computador (Windows)

1. Deixar a impressora de comandas como padrão no Windows, com o papel certo (58 ou 80 mm).
2. Criar um atalho com o texto mostrado na tela de configuração. Ele abre um Chrome separado com `--kiosk-printing`, que imprime sem perguntar.
3. Abrir por esse atalho, entrar com a conta e tocar em "Usar este computador".
4. Deixar o painel aberto. Pode ficar em segundo plano, mas o computador não pode suspender.

Sem o atalho, o Chrome abre a janela de impressão a cada comanda.

## Limites

- "Impressa" quer dizer que o navegador entregou a folha. Sem papel ou com a impressora desligada, o sistema não fica sabendo.
- Limpar os dados do navegador apaga a escolha: basta tocar de novo em "Usar este computador".

## Publicar

Aplicar `20261227120000_order_auto_printing` **antes** do deploy. Ela cria as duas tabelas e liga o recurso nas lojas do Profissional e do Completo. Entre a migration e o deploy, essas lojas aparecem como "Personalizado" no admin; volta ao normal com a versão nova. Para desligar em uma loja: `orderPrintingEnabled=false`; o botão continua.
