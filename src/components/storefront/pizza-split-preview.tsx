/**
 * Desenho da pizza dividida: um círculo cortado em partes iguais, com cada
 * sabor escolhido numa fatia. Fatias ainda sem sabor ficam vazias.
 */

/** Tons da cor da loja para separar as fatias (mesma ordem da legenda). */
export const PIZZA_SLICE_OPACITIES = [1, 0.62, 0.38, 0.2, 0.8, 0.5, 0.3, 0.12] as const;

function slicePath(index: number, parts: number, radius: number, center: number) {
  const start = (index / parts) * 2 * Math.PI - Math.PI / 2;
  const end = ((index + 1) / parts) * 2 * Math.PI - Math.PI / 2;
  const x1 = center + radius * Math.cos(start);
  const y1 = center + radius * Math.sin(start);
  const x2 = center + radius * Math.cos(end);
  const y2 = center + radius * Math.sin(end);
  const largeArc = end - start > Math.PI ? 1 : 0;
  return `M ${center} ${center} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
}

export function PizzaSplitPreview({
  parts,
  filled,
  size = 72,
}: {
  /** Em quantas fatias a pizza é dividida. */
  parts: number;
  /** Quantas fatias já têm sabor. */
  filled: number;
  size?: number;
}) {
  const center = 50;
  const radius = 44;
  const slices = Math.max(1, parts);
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      className="pizza-split-preview shrink-0"
    >
      <circle cx={center} cy={center} r={radius + 4} className="pizza-split-crust" />
      {slices === 1 ? (
        <circle
          cx={center}
          cy={center}
          r={radius}
          className={filled > 0 ? 'pizza-split-slice' : 'pizza-split-empty'}
        />
      ) : (
        Array.from({ length: slices }, (_, index) => (
          <path
            key={index}
            d={slicePath(index, slices, radius, center)}
            className={index < filled ? 'pizza-split-slice' : 'pizza-split-empty'}
            style={
              index < filled
                ? { fillOpacity: PIZZA_SLICE_OPACITIES[index % PIZZA_SLICE_OPACITIES.length] }
                : undefined
            }
          />
        ))
      )}
    </svg>
  );
}
