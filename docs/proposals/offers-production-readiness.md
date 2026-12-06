# Ofertas — execução do plano de produção

Plano aprovado em 10/09/2026. Implementação incremental; este documento não representa autorização de deploy, migrations remotas ou ativação de ofertas.

## Decisões aprovadas

- Vitrine com destaques compactos e preço promocional integrado ao catálogo.
- Configuração individual de cada unidade do combo; repetir a quantidade do combo repete sua composição.
- Identificação verificada para benefícios limitados por pessoa, mantendo a compra comum como visitante.
- Cobertura futura de toda a jornada e dos sete tipos de oferta, incluindo dashboard.
- Preservar o trabalho preexistente de Fidelidade V3, sem misturá-lo aos commits de ofertas.

## Etapa 1 — correções da vitrine e configuradores

Implementado:

- Imagens com contêiner dimensionado, fallback e respeito à opção de esconder fotos.
- Correção do acesso a campos de combo quando uma promoção de produto não tem foto.
- Vitrine alinhada à largura do catálogo, faixa de até seis destaques e botão para ver todas.
- Busca também filtra as ofertas por título, descrição e componentes.
- Preço promocional nas categorias e destaques, abertura do produto e ordenação por preço.
- Preço inicial de combos considera deltas e os adicionais obrigatórios mais baratos; escolha flexível inicial de menor preço. Sem promessa de economia fixa para escolhas variáveis.
- Opções roláveis, rodapé de compra independente, fechamento sempre acessível e controles de quantidade de pelo menos 44 px.
- Tokens da loja, foco de retorno à oferta, IDs únicos dos grupos de opções e limite de 500 caracteres nas observações.
- Validação de grupos obrigatórios com mínimo zero e de mínimos condicionais em grupos opcionais alinhada ao validador existente.

A cotação do servidor continua sendo a autoridade. Esta etapa não altera os contratos de combo, limites, modalidades ou a seleção de ofertas no servidor.

### Validação reproduzível

- Testes de componente: `npm test -- tests/unit/storefront-offers.test.tsx tests/unit/offer-presentation.test.ts tests/unit/catalog-view.test.tsx tests/unit/catalog-filter.test.ts`
- Layout dos componentes reais sem banco: `npx playwright test --config=playwright.offers.config.ts`. Fixture explicitamente identificada como teste, fora das rotas de produção; somente o adaptador de imagem do Next é substituído. Exercita CSS e componentes reais em 320×640, 390×844, 768×600 e 1280×720, com axe no modal.
- Aplicação real: definir `E2E_OFFERS_STORE_SLUG`, opcionalmente `E2E_OFFERS_COMBO_NAME`, e rodar `npx playwright test tests/e2e/storefront-offers-real.spec.ts --project=chromium`. Requer loja de testes com combo ativo e imagens habilitadas; não envia pedidos.
- Capturas geradas ficam em `test-results`, ignorado pelo Git. Não substituir testes reais por protótipos estáticos.

Histórico do ambiente: a prévia inicial usando `.env.local` abriu Burger do Zé sem ofertas e registrou erro Prisma P2022 (coluna ausente). Em uma execução posterior, autorizada separadamente, foi aplicada a migration `20260902120000_customer_relationship_v3`, e o Prisma confirmou as 81 migrations em dia. O cardápio real não foi revalidado depois disso. A verificação isolada não comprova integração com o staging nem funcionamento de pedidos reais.

Resultados desta etapa: 107 testes aprovados em 11 arquivos, executados com `--maxWorkers=1`; quatro testes de layout em navegador aprovados; axe sem violações no modal nos quatro tamanhos; lint dos arquivos alterados sem erros nem avisos; build final do Next aprovado, incluindo TypeScript e geração das páginas. O build precisou de acesso à rede para obter as fontes externas. Uma execução unitária paralela teve dois timeouts de cinco segundos; ambos passaram na execução sequencial, sem relaxar o timeout. Não foi executada a suíte completa do projeto nem o build OpenNext. As capturas verificam imagem/fallback e geometria no ambiente isolado, não o carregamento de assets pelo Worker de staging.

## Avanço de 10/09/2026 — motor e configuração individual

Implementado no código, ainda sem liberação remota:

- **Motor de cotação (item 1 do plano):** `StoreOffer` tem precedência por ID sobre combos e promoções legados. Pausa, arquivamento, agenda ou modalidade incompatível não reativam um espelho legado. Promoções legadas não espelhadas continuam sendo consideradas junto das ofertas canônicas.
- Descontos de produto, quantidade e BOGO agregam as unidades avulsas do mesmo produto antes de calcular o limite por pedido. O rateio por linha usa centavos inteiros, maior resto e desempate por ID; adicionais continuam integralmente cobrados.
- Conflitos de produtos ausentes não bloqueiam o carrinho; ofertas de frete não conflitam na retirada. Limites de combos são somados entre composições diferentes do mesmo combo.
- Criação canônica, criação/edição de promoção legada e reativação usam a mesma validação de conflito, com modalidade, agenda e trava por escopo dentro da transação serializável existente. Testes unitários verificam a ordem e o escopo; não substituem um teste concorrente em PostgreSQL.
- **Configuração individual (item 2 do plano):** intenção V2 com grupo, índice da unidade, escolha, adicionais e observação. O configurador compartilhado de combos fixos/flexíveis separa cada unidade; aumentar a quantidade repete a composição. A edição de carrinhos V1 expande as escolhas existentes para cada unidade, sem descartar seus dados.
- Quote, posições dos componentes e snapshots mantêm as unidades separadas. Fingerprints de idempotência incluem grupo/índice no V2 e preservam a serialização V1 sem campos adicionais. O ledger conta aplicações reais, não parcelas do rateio.
- A sacola mostra componentes, adicionais e observações individualmente, com total do combo obtido da cotação. Não inventa um preço unitário exato quando o desconto por linha gera fração de centavo.
- Barra fixa de fechamento separada da área rolável; controles e compra continuam alcançáveis em telas pequenas.

Validação deste passe: 152 testes aprovados em 15 arquivos com `--maxWorkers=1`; TypeScript sem erros; lint dos arquivos alterados sem erros ou avisos; quatro testes de navegador com axe aprovados em 320×640, 390×844, 768×600 e 1280×720. A fixture usa duas unidades configuráveis e verifica que as escolhas não se misturam. Capturas de 320 e 1280 foram inspecionadas após o ajuste da barra superior. Uma execução restrita do Playwright ficou presa no encerramento dos subprocessos; a execução local com permissão de subprocessos terminou normalmente. Build de produção do Next aprovado, incluindo TypeScript e geração das páginas; não equivale ao build OpenNext nem ao deploy do Worker. A suíte completa do projeto e os testes concorrentes em banco real continuam pendentes.

Nenhuma migration nova, backfill, ativação de oferta ou deploy foi realizado neste passe.

## Avanço de 10/09/2026 — identidade, cotas e recuperação

Implementado localmente, ainda dependente de migration e validação integrada:

- Ledger com `consumerIdentityId` opcional, relação protegida contra exclusão e índice por loja/oferta/identidade/status. Migration aditiva `20260910173701_offer_verified_identity`, com RLS e revogação de acesso público ao ledger. Gerada por diferença de schemas e revisada; **não aplicada em nenhum banco neste passe**.
- Benefícios limitados por pessoa exigem sessão válida, não revogada, com telefone ou e-mail verificado, vínculo ao tenant e recurso de identidade habilitado na loja. Identificação por telefone informado, reconhecimento ou simples flag do navegador não concede o benefício.
- A cotação lê cotas privadamente, sem cache, e a criação do pedido repete a verificação sob trava ordenada por oferta, dentro da transação serializável existente. Reserva e pedido permanecem atômicos; a unicidade por oferta/pedido preserva o retry. O limite conta pedidos reservados/consumidos, não parcelas de rateio nem aplicações dentro do mesmo pedido.
- Sem evidência histórica de autenticação no momento da compra, não há backfill automático por telefone/cliente. Uma oferta com limite pessoal e usos reservados/consumidos sem identidade fica indisponível até revisão operacional. Não apagar o histórico nem zerar cotas para contornar essa revisão.
- Fluxos existentes de conclusão e cancelamento mantidos: consumo/liberação condicionados a `RESERVED`; falhas/cancelamento no pagamento encerram a reserva. O mero vencimento de `expiresAt` não libera uma cota com pagamento ainda em andamento. Esses caminhos ainda precisam do ensaio integrado com o provedor.
- Promoções automáticas inelegíveis são retiradas do cálculo com aviso; visitante pode comprar os produtos avulsos pelo total atualizado. Combo indisponível exige remoção/revisão explícita, sem conversão silenciosa. Sacola e checkout explicam o motivo e oferecem confirmação em Meus pedidos quando aplicável.
- Sacola e checkout revalidam ao retomar foco/visibilidade, ao retornar pelo histórico e a cada minuto visível. Eventos simultâneos são agrupados; respostas abortadas não substituem a cotação atual. A criação do pedido continua revalidando os valores.

Validação: suíte unitária completa de `tests/unit` aprovada com `--maxWorkers=1`: **277 arquivos, 1.658 testes**. Recorte de identidade/cotação/avisos: 84 testes aprovados e dois de integração ignorados; a verificação final dos hooks, incluindo respostas fora de ordem, passou com oito testes. Testes novos cobrem sessão verificada/expirada, participação como visitante, cotas e histórico sem atribuição, retorno à página, descarte de listeners e avisos de recuperação. TypeScript, validação do schema Prisma, lint dos arquivos alterados e build de produção do Next aprovados. Quatro testes de navegador aprovados, com axe no configurador e nos avisos, nos mesmos quatro tamanhos da etapa anterior; capturas dos avisos em 320 e 1280 px inspecionadas. A primeira execução visual falhou por dependência de navegação do Next na fixture; o link de confirmação passou a usar navegação HTML nativa, e a repetição passou. Não foi executado o build OpenNext nem a jornada integrada no Worker.

Ensaio concorrente preparado em `tests/integration/offer-usage-postgres.test.ts`: executa a migration real em schema aleatório, testa última cota pessoal/global, rollback, retry e liberação. Só aceita `OFFERS_TEST_DATABASE_URL` apontando para PostgreSQL local com banco de nome terminado em `_test`, sem parâmetros de URL; não carrega `.env.local` nem aceita host remoto. Executar com `npx vitest run tests/integration/offer-usage-postgres.test.ts`. **Dois testes ignorados nesta máquina, pois não há banco local configurado; concorrência real ainda não comprovada.** O schema temporário criado pelo teste é removido no encerramento.

## Avanço de 10/09/2026 — PostgreSQL, contrato público e gestão

### Banco e concorrência comprovados

- Aplicada a migration `20260910173701_offer_verified_identity` no banco configurado deste projeto, mediante autorização. O Prisma confirmou 82 migrations em dia naquele momento.
- Preflight e postflight nas conexões direta e de runtime confirmaram acesso ao ledger privado, RLS habilitado e ausência de SELECT para `anon` e `authenticated`. A conexão de runtime atualmente usa a role `postgres`, com bypass de RLS; a aplicação continua responsável pelo escopo e pela autorização. Isso não comprova acesso por uma role futura de menor privilégio.
- Dois testes de concorrência passaram em PostgreSQL 17 local real: última cota pessoal/global, rollback, retry e liberação. O teste aplicou a migration em schema aleatório e removeu apenas esse schema. PostgreSQL portátil mantido em diretório local ignorado; nenhum serviço do Windows instalado.
- Nenhuma ativação de recurso, backfill de identidade, pedido ou cobrança remota foi realizado.

### Implementado localmente

- Contrato público canônico dos sete tipos, com precedência sobre espelhos legados inclusive pausados, arquivados e encerrados. Produtos indisponíveis e opções obrigatórias impossíveis são filtrados; definições compartilhadas não incluem identidade nem contagens privadas.
- Benefícios automáticos de quantidade, BOGO, carrinho e entrega aparecem com condições, pedido mínimo, modalidade e limites. Benefícios pessoais são ocultados quando a confirmação de acesso não está habilitada na loja.
- Catálogo e favoritos usam preços promocionais coerentes; condições pessoais, por modalidade ou de disponibilidade limitada não viram preço irrestrito no produto. A cotação continua sendo a autoridade.
- Vitrine atualiza agenda no limite do minuto e revalida ao retomar foco, visibilidade e histórico. Respostas antigas não substituem a última atualização. Uma falha de rede mantém definições anteriores, mas não impede a remoção local de ofertas encerradas.
- Gestão canônica com criação/edição dos sete tipos, tipo imutável, versão otimista, preservação do ID e do histórico, limites editáveis, composição fixa/flexível, revisão explícita antes de salvar e recuperação sem apagar os campos.
- Data final inclusiva na interface e exclusiva na persistência; revisão inclui dias, horários, modalidades e limites. Listagem com filtros e paginação preservados, status encerrado e motivos de indisponibilidade ligados a cotas/identidade. Ações protegidas contra cliques duplicados.
- Imagem própria opcional: upload autenticado com permissão de ofertas, limites no corpo real e validação pelo serviço de assets; associação restrita à loja/tenant e a asset ativo. Fallback para a foto do produto, sem alterar a imagem do produto comprado. Assets referenciados por ofertas são preservados ao substituir fotos de produtos.
- Nova migration aditiva `20260910193500_offer_image_asset`: coluna opcional, índice e FK composta por asset/tenant/loja. Gerada por diferença de schemas; **ainda não aplicada em nenhum banco**. Não publicar este código antes de aplicá-la.

### Verificação e limitações deste passe

- TypeScript, lint dos arquivos alterados, validação do schema Prisma e `git diff --check` passaram. A rodada completa de unitários terminou com 280 arquivos aprovados e dois com falha (1.691 testes aprovados de 1.693). Houve edições durante a execução: a expectativa de capability ainda antiga e a versão carregada do serviço de substituição de imagem falharam nessa rodada. Após as correções, a execução final dos sete arquivos afetados passou com 60 testes, incluindo ambos os arquivos. Não registrar a rodada completa como integralmente aprovada; repetir com o código congelado antes da liberação.
- Seis testes de navegador passaram: quatro tamanhos de vitrine/configurador (320, 390, 768 e 1280 px) e gestão em 390/1280 px, com axe e recuperação de erro. Capturas de gestão inspecionadas em dois ciclos. As orientações da skill Impeccable guiaram condições legíveis, ações acessíveis e preservação dos tokens existentes.
- A fixture usa componentes e CSS reais, mas substitui imagem/navegação/ações do Next. **Não é integração real com banco, R2 ou Worker.** Nenhum pedido é enviado.
- O build do Next falhou exclusivamente na obtenção das três fontes do Google por restrição de rede; este passe não tem build aprovado. OpenNext não executado.
- A preparação do schema completo no PostgreSQL local (`prisma db push --skip-generate`, com URLs locais explícitas) foi negada pelo mecanismo de aprovação, que informou limite de uso. A operação não foi executada nem contornada.
- Foi solicitada autorização para publicar no staging e criar uma loja isolada com pedidos fictícios/pagamento offline. Sem resposta explícita a essa autorização, não executar essas escritas remotas.
- PostgreSQL local e o processo antigo do teste visual foram encerrados; os dados/binaries locais ignorados foram preservados. Nenhum dado de usuário foi excluído.

## Atualização de 20/09/2026 — migration de imagem aplicada

Mediante solicitação explícita do usuário, aplicada `20260910193500_offer_image_asset` via `prisma migrate deploy` no banco Supabase configurado em `.env.local`. Era a única migration pendente. O status final confirmou **83 migrations em dia**.

Postflight somente leitura nas conexões `DIRECT_URL` e `DATABASE_URL` confirmou coluna `imageAssetId` nullable/text, índice válido, FK validada e composta por imagem/tenant/loja com `ON DELETE RESTRICT`, RLS preservado e leitura da coluna pelo runtime. Nenhum dado foi removido, nenhum recurso foi ativado e não houve commit, push ou deploy da aplicação. As demais validações de produção continuam pendentes.

## Próximas etapas pendentes

1. **Migrations concluídas:** identidade e imagem aplicadas; status e verificações pós-migration aprovados. Prosseguir com as validações integradas abaixo, sem reaplicar manualmente o SQL.
2. **Integração real:** preparar schema completo local ou loja isolada no staging autorizado; testar criação/edição/pausa/arquivo, imagens via R2, os sete tipos, V1/V2, sacola → cotação → pedido → operação. Não usar a loja real como massa descartável.
3. **Cotas e pagamentos:** validar reserva/consumo/liberação em pedidos, cancelamento, falha e webhook do provedor em ambiente de testes; cupons e fidelidade juntos; confirmar valores persistidos e histórico. Não fazer cobrança real.
4. **Gestão e acessibilidade:** ampliar status indisponível para degradação de produtos/composições; testar toda a gestão com autenticação real, seleção/upload de imagem e conflitos entre editores. Concluir zoom, teclado e leitor de tela na aplicação, além da cobertura automatizada já executada.
5. **Liberação:** repetir regressão/build do Next com fontes acessíveis, build OpenNext, E2E do Worker e rollout por loja somente com autorização. Não há novo commit, push ou deploy neste passe.

Nenhuma conclusão de “pronto para produção” deve ser emitida antes de encerrar essas pendências.
