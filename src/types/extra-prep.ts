import type { ExtraPrepLimits } from '@/domain/orders/prep-time';

export interface ExtraPrepDto {
  timeZone: string;
  /** Prazo normal da loja. */
  min: number;
  max: number;
  extra: { minutes: number; until: string } | null;
  /** `null` com a loja fechada: não há o que estender. */
  limits: ExtraPrepLimits | null;
  /** Há região de entrega com prazo próprio, que também recebe o tempo extra. */
  zonesWithOwnTime: boolean;
}

/** Tempo extra ligado agora, para o painel e a Cozinha. */
export interface ExtraPrepSummaryDto {
  minutes: number;
  until: string;
  /** Prazo que o cliente vê, já somado. */
  range: string;
}
