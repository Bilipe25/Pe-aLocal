/** Leva a tela e o foco a um grupo de opções que ficou sem resposta. */
export function revealOptionGroup(
  container: Element | null | undefined,
  groupId: string | undefined,
) {
  const section = [...(container?.querySelectorAll<HTMLElement>('[data-option-group]') ?? [])].find(
    (element) => element.dataset.optionGroup === groupId,
  );
  if (!section) return;
  section
    .querySelector<HTMLElement>('[role="radio"], [role="checkbox"]')
    ?.focus({ preventScroll: true });
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  section.scrollIntoView?.({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
}
