# Banners • etapa 1

A etapa prepara os dados, a validação de disponibilidade e as permissões. O cardápio e o painel ainda usam a interface anterior. Nenhuma rota entrega o formato novo aos clientes. O código de gestão é interno ao servidor.

## Banco e isolamento

O arquivo `prisma/migrations/20270104120000_menu_banners/migration.sql` é uma proposta aditiva. Nenhuma migration foi aplicada. Registros com `kind` nulo continuam no formato de Aparência. A nova permissão de divulgação em `coupons.isPublic` começa desligada. O novo formato aceita apenas vínculos da mesma loja. As chaves de destino podem ser anuladas quando o item é excluído sem apagar o registro do banner ou perder a loja de origem. Preços e descontos continuam nas respectivas origens.

A configuração de servidor `MENU_BANNERS_SCHEMA_READY` fica ausente por padrão. Só deve indicar true se o esquema estiver instalado, após autorização. Essa configuração controla a compatibilidade com o banco. Depois de gravar registros novos, mantenha o filtro do formato anterior ativo até a retirada de Aparência na etapa 3. Desligar essa configuração com dados novos faria o leitor antigo perder o filtro de formato. A publicação do recurso continua separada dessa configuração.

A gestão usa a loja ativa da sessão e as permissões VIEW_OFFERS e MANAGE_OFFERS. Gravações travam a linha de limites da loja e conferem a versão. Três posições podem ser reservadas. A disponibilidade temporária é derivada na leitura. Desativação, edição, substituição e arquivamento são operações auditadas.

## Como repetir os testes

No diretório desta branch, com as dependências do projeto e o cliente Prisma gerado localmente, execute o comando abaixo. Nenhum teste novo precisa de URL de banco, credenciais, migration ou acesso à rede externa.

```sh
pnpm exec vitest run tests/integration/menu-banners.test.ts tests/unit/menu-banner.test.ts tests/unit/store-banner-service.test.ts tests/unit/public-store-query.test.ts tests/unit/public-coupons.test.ts tests/unit/store-customization-service.test.ts tests/unit/customization-editor.test.tsx tests/unit/catalog-view.test.tsx tests/unit/public-offers.test.ts src/domain/offers/schedule.test.ts --maxWorkers 2 tests/unit/menu-banners-migration.test.ts
```

O teste de integração usa PostgreSQL em memória com PGlite, porta local efêmera e dados fictícios. Cria um esquema mínimo independente do SQL proposto. Exercita o Prisma e a transação real do serviço com sessão e expediente simulados. O ambiente usa uma conexão, portanto valida a ordem de gravação, a versão e a reversão da transação, mas a disputa de travas entre sessões PostgreSQL independentes ainda precisa de validação. A migration teve revisão estática e comparação offline dos modelos. A execução do SQL e das chaves estrangeiras no esquema completo depende de autorização.

## Resultado local

Passaram 129 testes em 11 arquivos. São 19 de regras, 13 de integração, 4 de revisão estática da migration e 93 de regressão. A suíte selecionada inclui os testes atuais de catálogo, Aparência, ofertas, horários, cupons e banners antigos.

Na amostra local de dez leituras após duas de aquecimento, a consulta pública anterior sem banners executou dois SELECTs com e sem o filtro de formato. As medianas foram 4,01 ms sem o filtro e 3,85 ms com ele. A leitura administrativa com um ou três banners de produto executou três SELECTs em ambos os cenários, com expediente simulado. A medição caracteriza o acesso a dados isolado. A medição da página inteira com o novo componente pertence à etapa 2.

O diretório local `deploy-evidence/banners-etapa-1/` contém a saída do Vitest e oito capturas de referência feitas com os componentes existentes em Chromium, dados fictícios e ações de rede bloqueadas. São recortes de Aparência e do cardápio em 360×800, 390×844, 820×1180 e 1440×900. O teste antigo de prévia emite avisos de atualização React fora de act e o ambiente de captura registrou avisos de ResizeObserver. Essas telas não foram alteradas.
