-- Assistente de IA v2.3:
--  * ai_store_memories: anotações que o dono pede para a IA lembrar sobre a
--    loja (até 12 por loja, curtas). Entram no contexto do chat.
--  * ai_feedback: 👍/👎 do lojista nas respostas, com a pergunta e a resposta
--    (texto do próprio painel, sem dados de cliente) para melhorar o prompt.
BEGIN;

CREATE TABLE "ai_store_memories" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_store_memories_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_store_memories_text_check" CHECK (char_length("text") BETWEEN 3 AND 200)
);

CREATE INDEX "ai_store_memories_storeId_createdAt_idx" ON "ai_store_memories"("storeId", "createdAt");

ALTER TABLE "ai_store_memories" ADD CONSTRAINT "ai_store_memories_storeId_tenantId_fkey"
  FOREIGN KEY ("storeId", "tenantId") REFERENCES "stores"("id", "tenantId")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TYPE "AiFeedbackRating" AS ENUM ('UP', 'DOWN');

CREATE TABLE "ai_feedback" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "userId" TEXT,
    "feature" TEXT NOT NULL,
    "answerKey" TEXT NOT NULL,
    "rating" "AiFeedbackRating" NOT NULL,
    "reason" TEXT,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_feedback_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_feedback_question_check" CHECK (char_length("question") <= 500),
    CONSTRAINT "ai_feedback_answer_check" CHECK (char_length("answer") <= 2000),
    CONSTRAINT "ai_feedback_reason_check" CHECK ("reason" IS NULL OR char_length("reason") <= 40)
);

-- Um voto por pessoa e resposta (votar de novo troca o voto).
CREATE UNIQUE INDEX "ai_feedback_storeId_userId_answerKey_key" ON "ai_feedback"("storeId", "userId", "answerKey");
CREATE INDEX "ai_feedback_createdAt_idx" ON "ai_feedback"("createdAt");

ALTER TABLE "ai_feedback" ADD CONSTRAINT "ai_feedback_storeId_tenantId_fkey"
  FOREIGN KEY ("storeId", "tenantId") REFERENCES "stores"("id", "tenantId")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Tabelas de servidor: o navegador nunca lê nem grava direto.
ALTER TABLE "ai_store_memories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ai_feedback" ENABLE ROW LEVEL SECURITY;

COMMIT;
