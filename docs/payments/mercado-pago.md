# Pix online por loja — Mercado Pago

## Escopo

O PedidoLocal mantém o pagamento manual como comportamento padrão. O Pix online usa a Orders API do Mercado Pago com uma conexão OAuth própria por estabelecimento; os valores são recebidos diretamente pela conta conectada da loja.

Uma nova cobrança online só é criada quando todas as condições abaixo forem verdadeiras:

1. `MERCADO_PAGO_ENABLED=true` no ambiente;
2. `StoreEntitlement.onlinePaymentsEnabled=true` para a loja;
3. `StoreSettings.paymentMode=ONLINE`;
4. a conexão Mercado Pago da loja está `ACTIVE`.

Se uma condição falhar, o checkout volta ao modo manual sem apagar a preferência, a conexão nem o histórico. Desligar o kill switch ou o entitlement bloqueia novas conexões e cobranças, mas webhooks e reconciliação de cobranças existentes continuam funcionando.

O modo `ONLINE` altera apenas o processamento do Pix. Dinheiro e cartão no recebimento continuam aparecendo no checkout quando estiverem habilitados nas formas aceitas da loja e seguem pelo fluxo manual. Quando o Pix automático está disponível, ele substitui o Pix manual para evitar duas opções com o mesmo nome.

## Variáveis

```dotenv
APP_ENV=development
MERCADO_PAGO_ENABLED=false
MERCADO_PAGO_CLIENT_ID=
MERCADO_PAGO_CLIENT_SECRET=
MERCADO_PAGO_REDIRECT_URI=https://SEU_HOST/api/integrations/mercado-pago/oauth/callback
MERCADO_PAGO_WEBHOOK_SECRET=
MERCADO_PAGO_CREDENTIAL_ENCRYPTION_KEY=
MERCADO_PAGO_TEST_APPLICATION_ID=
MERCADO_PAGO_TEST_ACCESS_TOKEN=
```

`MERCADO_PAGO_CLIENT_ID`, `MERCADO_PAGO_TEST_APPLICATION_ID` e `MERCADO_PAGO_REDIRECT_URI` são configurações públicas e podem ser declaradas como `vars` do Worker. `MERCADO_PAGO_TEST_APPLICATION_ID` corresponde ao **N.º da aplicação** mostrado em **Testes → Credenciais de teste**; ele não substitui o Client ID principal. `MERCADO_PAGO_CLIENT_SECRET`, `MERCADO_PAGO_WEBHOOK_SECRET`, `MERCADO_PAGO_CREDENTIAL_ENCRYPTION_KEY` e `MERCADO_PAGO_TEST_ACCESS_TOKEN` são secrets; a chave de criptografia deve conter 32 bytes aleatórios codificados em base64. O ID e o Access Token de teste existem somente em desenvolvimento/staging. Secrets e tokens nunca devem ser gravados no repositório, logs ou respostas públicas.

As configurações `MERCADO_PAGO_*`, além de `APP_ENV`, também precisam existir no Worker auxiliar `order-events`, porque ele processa a inbox de webhooks, renova tokens e executa a reconciliação periódica. No staging, as configurações públicas ficam versionadas em `wrangler.order-events.jsonc`; os secrets permanecem armazenados exclusivamente no Cloudflare. O Access Token de teste deve ser configurado tanto no Worker principal quanto no auxiliar. Nesse Worker, use `MERCADO_PAGO_RECONCILIATION_ENABLED=true` somente no ambiente preparado. O kill switch de novas cobranças continua independente da reconciliação.

## OAuth em staging / sandbox

O ambiente do OAuth é determinado no servidor por `APP_ENV`; não existe flag `NEXT_PUBLIC`:

- `APP_ENV=development` ou `APP_ENV=staging`: a conta autorizadora deve ser um usuário Vendedor de teste, identificado pela tag oficial `test_user`;
- `APP_ENV=production`: a conta autorizadora deve ser real e não pode possuir a tag `test_user`.

A troca do código OAuth usa a autorização padrão do vendedor com PKCE, sem enviar `test_token`. No sandbox o backend exige uma credencial `APP_USR-`, consulta o perfil oficial, exige a tag `test_user` e compara o ID com o `user_id` do token. A autorização da conta e a escolha da credencial de cobrança são etapas separadas.

Se a resposta omitir `live_mode` no sandbox, o sistema trata o token como potencialmente produtivo e grava `liveMode=true` por segurança. Somente `live_mode=false` explícito permite criar Pix de teste com o OAuth do vendedor. Valores inválidos ou nulos são rejeitados. Em produção o campo continua obrigatório.

O refresh segue o contrato oficial apenas com `client_id`, `client_secret`, `grant_type=refresh_token` e `refresh_token`; ele não envia `test_token`. Antes da rotação atômica, o backend revalida a compatibilidade `APP_USR-`, a identidade do vendedor e a tag `test_user` conforme `APP_ENV`. Uma conexão antiga com credencial `TEST-` é marcada como `REAUTH_REQUIRED` e precisa ser reconectada.

`MERCADO_PAGO_CLIENT_ID` e `MERCADO_PAGO_CLIENT_SECRET` identificam a aplicação OAuth. Em produção as cobranças usam o OAuth do vendedor. No staging, conexões com `liveMode=true` usam o token de teste da aplicação para as cobranças simuladas. Com OAuth de sandbox, as novas cobranças recebem o prefixo `pl_sb_oauth_` na referência externa. O sistema lê a referência persistida localmente para escolher a credencial em todas as etapas, inclusive nas retentativas, nos webhooks e nos reembolsos. Mantenha as credenciais de teste da aplicação para pedidos anteriores.

### Configuração conceitual de staging

```dotenv
APP_ENV=staging
MERCADO_PAGO_ENABLED=true
MERCADO_PAGO_CLIENT_ID=<application-client-id>
MERCADO_PAGO_CLIENT_SECRET=<secret-configurado-fora-do-repositório>
MERCADO_PAGO_REDIRECT_URI=https://pedidolocal-staging.gabriellion97.workers.dev/api/integrations/mercado-pago/oauth/callback
MERCADO_PAGO_WEBHOOK_SECRET=<segredo-do-webhook-de-teste>
MERCADO_PAGO_CREDENTIAL_ENCRYPTION_KEY=<chave-base64-de-32-bytes>
MERCADO_PAGO_TEST_APPLICATION_ID=<número-da-aplicação-em-credenciais-de-teste>
MERCADO_PAGO_TEST_ACCESS_TOKEN=<access-token-de-teste-da-aplicação>
```

Use uma conta de teste do tipo vendedor para representar o estabelecimento na autorização OAuth. Para criar e consultar o Pix simulado, configure o **N.º da aplicação** e o Access Token exibidos em **Suas integrações → Testes → Credenciais de teste** como `MERCADO_PAGO_TEST_APPLICATION_ID` e `MERCADO_PAGO_TEST_ACCESS_TOKEN` nos dois Workers de staging. Nunca reutilize esses valores em produção. O segredo de webhook de staging deve ser o segredo de teste, separado do segredo produtivo.

### Smoke test de staging

1. Configure staging como acima e mantenha produção inalterada.
2. Crie ou selecione uma conta de teste do tipo vendedor.
3. Habilite `onlinePaymentsEnabled` apenas para a loja de teste.
4. Como proprietário, clique em **Conectar Mercado Pago** e autentique a conta vendedor de teste.
5. Confirme que o callback retorna ao staging e a conexão fica `ACTIVE`. Uma conexão com `liveMode=true` permite simular Pix via credencial da aplicação, mas não comprova o uso do OAuth na cobrança. Nunca use um token produtivo para simular uma cobrança.
6. Confirme que o Worker principal e o `order-events` possuem `MERCADO_PAGO_TEST_APPLICATION_ID` e `MERCADO_PAGO_TEST_ACCESS_TOKEN`, selecione `paymentMode=ONLINE`, gere um pedido Pix sandbox e valide webhook/reconciliação, Central e Merchant Push.
7. No checkout sandbox, a Orders API aceita somente o cenário Pix predefinido pelo Mercado Pago: total exato de `R$ 50,00`, `payer.email=test_payer@example.com` e `payer.first_name=APRO`. O checkout valida esses valores antes de criar o pedido. A chamada envia `processing_mode=automatic`; em produção envia também `transactions.payments[].expiration_time=PT30M`. No sandbox o prazo é omitido, como no exemplo oficial, e o vencimento local segue valendo. Em produção, o valor e o e-mail reais são usados normalmente.
8. Execute o teste negativo: uma conta real, sem a tag `test_user`, deve ser rejeitada em staging e nunca deixar a conexão `ACTIVE`.
9. Para a avaliação, confira se a nova order aparece no ambiente de teste com ID `ORDTST…`, se a referência local começa com `pl_sb_oauth_` e se o Pix foi processado. Avalie esse ID pelo MCP. Confira os requisitos de OAuth e descrição na fatura separadamente. A descrição usa o nome normalizado da loja em `transactions.payments[].payment_method.statement_descriptor`.

Nenhum pagamento real deve ser feito nesse smoke test.

### Promoção futura para produção

Antes de habilitar uma loja produtiva, configure `APP_ENV=production`, a redirect URI produtiva e o segredo de webhook produtivo. Confirme que a troca OAuth continua sem `test_token` e que contas marcadas como `test_user` são rejeitadas. Nunca reutilize o segredo de webhook de teste em produção.

Referências oficiais consultadas:

- [OAuth Authorization Code e PKCE](https://www.mercadopago.com.br/developers/pt/docs/security/oauth/creation)
- [Renovação do Access Token](https://www.mercadopago.com.br/developers/pt/docs/security/oauth/renewal)
- [Contas de teste](https://www.mercadopago.com.br/developers/pt/docs/your-integrations/test/accounts)
- [Consulta oficial de usuários e tag `test_user`](https://developers.mercadolivre.com.br/pt_br/servico-consulta-de-usuarios)

## Configuração no Mercado Pago

- Redirect URI canônica: `/api/integrations/mercado-pago/oauth/callback`.
- Webhook único: `/api/webhooks/mercado-pago`. Em staging, configure a URL completa `https://pedidolocal-staging.gabriellion97.workers.dev/api/webhooks/mercado-pago`.
- Evento obrigatório: **Order (Mercado Pago)**, cujo payload usa `type=order`. A notificação opcional de vinculação continua usando `mp-connect`.
- Em staging, salve a URL na aba **Modo de teste** e confirme que a configuração da aplicação contém os tópicos `order` e `mp-connect`. A aba de produção é independente e deve permanecer sem URL até o rollout produtivo.
- O valor de `MERCADO_PAGO_WEBHOOK_SECRET` do Worker principal deve ser exatamente o segredo exibido para o modo de teste da aplicação. O Worker auxiliar também precisa do mesmo secret para manter uma configuração operacional coerente, embora a validação HMAC aconteça no Worker principal.
- Uma assinatura inválida gera apenas o evento sanitizado `MP_WEBHOOK_INVALID_SIGNATURE`, com um dos motivos `MISSING_INPUT`, `INVALID_FORMAT`, `EXPIRED_TIMESTAMP` ou `HMAC_MISMATCH`. Nenhum cabeçalho, assinatura ou secret é registrado. Se uma nova entrega retornar `401` com `HMAC_MISMATCH`, revise o secret do **Modo de teste** no Worker principal.
- O contrato estrito aceita tanto a notificação compacta quanto a variante oficial com a order expandida em `data`, rejeitando campos desconhecidos ou qualquer assinatura inválida. A variante expandida é reduzida a identificadores seguros; seu status nunca é usado como fonte de verdade. Em staging, o `application_id` de uma notificação real deve coincidir com `MERCADO_PAGO_TEST_APPLICATION_ID`; em produção, deve coincidir com `MERCADO_PAGO_CLIENT_ID`. A sondagem assinada do painel usa o Client ID principal e é aceita sem enfileirar a order fictícia.
- OAuth: PKCE S256, state de uso único e scopes `offline_access read write`.
- Hosts externos fixos: `auth.mercadopago.com`, `api.mercadopago.com` e `api.mercadolibre.com` apenas para validar a tag pública do vendedor.

## Ciclo do pedido

- O checkout online cria localmente `Order=AWAITING_PAYMENT`, `Payment=PENDING` e `MercadoPagoPayment=PENDING`.
- A chamada `POST /v1/orders` ocorre depois do commit, com valor calculado no servidor, `processing_mode=automatic`, Pix e uma idempotency key estável.
- Nenhum `ORDER_CREATED` operacional é emitido antes do pagamento.
- A persistência inicial aguardando Pix usa auditoria `CREATE`; `ORDER_CREATED` fica reservado ao instante em que a confirmação torna o pedido acionável e evita sinal prematuro na Central.
- O webhook é validado por HMAC, persistido de forma idempotente e recebe `200` sem aguardar chamadas externas. O Worker confirma o estado com `GET /v1/orders/{id}` usando a credencial da conta conectada.
- Históricos originados por uma notificação usam `source=WEBHOOK`; consultas iniciadas pelo tracking ou pelo reconciliador periódico usam `source=SYSTEM` e auditoria `source=RECONCILIATION`.
- Somente um pagamento integral e com valor exato promove o pedido para `PENDING`; essa transição grava históricos, auditoria e outbox na mesma transação.
- Falhas ambíguas mantêm o pedido em “Gerando seu Pix”. Antes de repetir o `POST`, o backend pesquisa a `external_reference`; conflitos `402/409/423`, timeout, `429` e `5xx` nunca geram uma nova idempotency key.
- Uma recusa determinística na criação não é apresentada como pedido confirmado: o checkout preserva carrinho e dados, mostra uma mensagem acionável e permite trocar para dinheiro/cartão ou iniciar uma nova tentativa de Pix.
- O tracking continua consultando enquanto o pagamento estiver pendente, mesmo depois de o QR Code ser criado. O Pix Copia e Cola também fica visível para seleção manual caso a API de clipboard não esteja disponível.
- O cron limita lote e concorrência, retoma criações ambíguas, consulta cobranças não finais, expira Pix vencidos e libera reservas de cupom.
- Cupons de pedidos online ficam reservados por tempo limitado e só incrementam `usageCount` quando o pagamento vira `PAID`.
- O ETA operacional nasce no instante da aprovação; enquanto o pedido estiver em `AWAITING_PAYMENT`, nenhuma promessa de entrega ou retirada é mostrada.
- Transições são monotônicas. `PAID` não regride, `REFUNDED` exige `PAID`, e aprovação tardia após cancelamento abre um alerta crítico em vez de alterar silenciosamente o pedido.
- Divergência de valor, status desconhecido, refund parcial e esgotamento de retentativas geram `PaymentProviderAlert` durável, sem payload bruto ou dados sensíveis.
- Alertas de falha na criação são resolvidos quando uma consulta autenticada comprova que a loja voltou a criar cobranças. Enquanto existirem falhas posteriores ao último sucesso, a configuração mostra separadamente “conta conectada” e “cobranças com falha”.

## Operação e rollback

O rollback imediato é definir `MERCADO_PAGO_ENABLED=false`. Isso muda apenas novos checkouts para o fluxo manual. Não remova tabelas ou credenciais enquanto houver pagamentos pendentes: webhook, refresh e reconciliação precisam continuar ativos.

A migration é aditiva. A aplicação desta migration e a configuração de secrets em staging/produção são tarefas operacionais separadas; não use `db push` nem down migration para este rollout.
