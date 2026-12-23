/** Tempo de cada etapa de uma operação, para os registros do servidor. Sem dados do cliente. */
export interface StepTimer {
  /** Fecha a etapa atual com este nome. Repetida (nova tentativa), soma. */
  mark(step: string): void;
  readonly steps: Record<string, number>;
}

export function createStepTimer(now: () => number = () => performance.now()): StepTimer {
  const steps: Record<string, number> = {};
  let last = now();
  return {
    steps,
    mark(step) {
      const current = now();
      steps[step] = (steps[step] ?? 0) + Math.round(current - last);
      last = current;
    },
  };
}
