-- Assistente de IA: respostas guardadas por loja. Evita pagar de novo pela
-- mesma pergunta e guarda o resumo do dia (chave com a data local da loja).
-- Só texto gerado pela IA a partir dos números do painel, sem dados de cliente.
BEGIN;

CREATE TABLE "ai_cached_answers" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "feature" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_cached_answers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_cached_answers_text_check" CHECK (char_length("text") <= 8000)
);

CREATE UNIQUE INDEX "ai_cached_answers_storeId_key_key" ON "ai_cached_answers"("storeId", "key");
CREATE INDEX "ai_cached_answers_expiresAt_idx" ON "ai_cached_answers"("expiresAt");

ALTER TABLE "ai_cached_answers" ADD CONSTRAINT "ai_cached_answers_storeId_tenantId_fkey"
  FOREIGN KEY ("storeId", "tenantId") REFERENCES "stores"("id", "tenantId")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Tabela de servidor: o navegador nunca lê nem grava direto.
ALTER TABLE "ai_cached_answers" ENABLE ROW LEVEL SECURITY;

COMMIT;
