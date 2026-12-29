# Relatórios avançados V2

## Escopo e acesso

A rota canônica é `/dashboard/reports`. Não existe uma implementação paralela de V2.

O acesso exige, em conjunto:

- `StoreEntitlement.advancedReportsEnabled` ativo para a loja;
- permissão canônica `VIEW_REPORTS` no papel atual;
- contexto autenticado com `tenantId` e `storeId` válidos.

Na versão atual, somente `OWNER` recebe `VIEW_REPORTS`. A página e cada Server Action repetem as verificações antes de consultar dados. Toda agregação ancora o intervalo em `tenantId`, `storeId` e `operationalStartedAt`.

## Definições comerciais

A conta de vendas é uma só para Visão geral, Histórico, Relatórios e IA: `src/server/repositories/store-sales.repository.ts`, explicada em `src/domain/reports/store-sales.ts`.

- **Vendas:** soma de `Order.total`, em centavos, dos pedidos feitos (`createdAt`) no período, pagos ou não. Cancelados, devolvidos e Pix online não pago ficam fora. Inclui a taxa de entrega, já com descontos, sem a taxa de serviço da mesa.
- **Falta receber:** parte das vendas ainda não paga.
- **Média:** vendas divididas pelos pedidos.
- **Cancelados:** pedidos do período cujo estado atual é `CANCELLED`.
- **Mais vendidos:** soma de `OrderItem.quantity` nos mesmos pedidos das vendas, agrupada por `productId`. O nome é o mais recente, priorizando o período atual. A tela mostra 5 e abre 10; a IA e os avisos seguem com 5. O valor é a soma de `OrderItem.itemTotal`: já tem os adicionais e ainda não tem descontos.
- **Pararam de vender:** 5 unidades ou mais no período anterior, nenhuma no atual e produto ainda no Catálogo. Só em períodos de 7 dias ou mais. Mostra se está à venda, esgotado ou pausado.
- **Adicionais pagos:** opções com preço, somadas pelo nome, vezes a quantidade do item. Tamanho e grupos de sabor (média ou maior preço) ficam fora.
- **De onde vem a venda:** Entrega, Retirada, Balcão (`PICKUP` com origem `POS`) e Mesa (`DINE_IN`, com o que o garçom lança). Cada pedido entra em um canal só e a soma é o total de Vendas; a porcentagem é sobre o valor. A IA recebe Retirada e balcão juntos.
- **Combos:** itens e adicionais do combo menos o desconto dele. Os itens também contam em Mais vendidos.
- **Tempo para aceitar:** média entre o início da operação e `acceptedAt`, sem agendados e sem pedidos do PDV.
- **Tempo de preparo:** média de `readyAt - preparingAt`.
- **Pedidos atrasados:** quantidade distinta de pedidos com registro em `OrderOperationalSlaAlert`. Some se o SLA estiver desligado.

## Períodos e comparação

O dia é o de funcionamento da loja, como no Fechamento: a madrugada conta para a noite anterior. A regra está em `src/domain/reports/report-period.ts`.

- **Hoje:** do começo do dia da loja até agora.
- **Ontem:** o dia anterior inteiro.
- **7 dias (padrão):** hoje e os seis dias anteriores.
- **Este mês:** do dia 1 até agora.
- **Escolher datas:** dias completos, no máximo 365.

O período anterior volta semanas inteiras, para comparar cada dia com o mesmo dia da semana, e para na mesma hora quando inclui hoje. A tela mostra os dois valores. Se a loja ainda não vendia no período anterior, não há comparação.

O período escolhido fica no endereço (`?periodo=hoje|ontem|7-dias|mes` ou `?de=…&ate=…`). Um endereço inválido abre em 7 dias.

A série mostra vendas por hora para um dia, por dia até 14 dias e por semana acima disso.

## Motor determinístico

O motor está em `src/domain/reports/advanced-report-insights.ts`. Não usa modelo de linguagem, causalidade, previsão ou dados pessoais. Cada insight carrega categoria, prioridade, tom, métrica de evidência, valores comparados e tamanho da amostra. No máximo três são gerados. A tela mostra em **O que fazer** só os que têm uma ação, e apenas quando os dois períodos têm a amostra mínima.

Limites centralizados atuais:

| Regra                         |      Limite |
| ----------------------------- | ----------: |
| Amostra mínima geral          |   5 pedidos |
| Mudança comercial relevante   |          8% |
| Base mínima de produto        |  5 unidades |
| Mudança absoluta de produto   |  3 unidades |
| Mudança percentual de produto |         15% |
| Janela horária                | 5 registros |
| Mudança no aceite             | 30 segundos |
| Mudança no preparo            | 60 segundos |
| Mudança operacional relativa  |         15% |
| Modalidade dominante          |         65% |
| Concentração no pico          |         25% |
| Insights visíveis             |           3 |

A ordem é estável: gargalo operacional, mudança comercial, movimento de produto, composição por modalidade e pico horário. Empates usam identificadores estáveis.

Movimentos percentuais de produto exigem base anterior válida. Um produto sem base anterior só aparece ao alcançar a quantidade mínima. As tendências comparam só quantidade.

## Privacidade e dados adiados

O DTO agregado não contém nome de cliente, telefone, endereço, notas ou identificador de cliente. As consultas não projetam esses campos.

Recorrência de clientes permanece adiada porque `customerId` é opcional e sua cobertura ainda não é comprovada. Combinações frequentes de itens também permanecem adiadas até existir benchmark específico que demonstre custo aceitável e uma regra clara para complementos e variações.

## Performance e migração

Não há cache compartilhado, biblioteca de gráficos, warehouse ou migration nesta entrega (`Migration: NONE`). As consultas são agregadas, parametrizadas e executadas em paralelo no servidor. O gráfico é SVG/HTML acessível e traz tabela equivalente.

O benchmark obrigatório está em `tools/reports-query-benchmark.mjs`. Ele:

- exige confirmação explícita de staging e valida o Project Ref da conexão;
- abre `BEGIN READ ONLY`;
- executa `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`;
- mede execução no banco e round-trip separadamente;
- registra índices, tipos de nó, blocos e sequential scans;
- cobre resumo, série semanal, tendências de produtos, durações, distribuição horária, gargalo por hora, modalidades e SLA distinto.

Execute somente em staging:

```powershell
$env:REPORTS_PERF_ACKNOWLEDGE_STAGING='true'
$env:REPORTS_PERF_PROJECT_REF='<project-ref-staging>'
$env:REPORTS_PERF_STORE_ID='<store-id-staging>'
pnpm perf:reports:queries
```

O orçamento padrão é p95 de 750 ms por agregação em uma janela de até 365 dias. Uma migration de índice só deve ser proposta a partir do plano e dos tempos medidos no volume real de staging.

## Estados e observabilidade

A interface oferece carregamento, vazio, amostra insuficiente, erro inicial e falha de atualização sem apagar os dados anteriores. O período e a explicação **Como calculamos** permanecem visíveis.

Falhas preservam os códigos sanitizados da Server Action. Logs do servidor devem manter somente IDs internos de tenant/loja e contexto técnico; não registrar o DTO completo nem dados de pedido.
