import { Ban, StickyNote } from 'lucide-react';

export type CustomerStaffProfile = {
  note: string | null;
  tags: string[];
  blocked: boolean;
} | null;

/** Marcadores e anotação interna da ficha, para a equipe (pedido e PDV). */
export function CustomerStaffNotes({
  profile,
  className = '',
}: {
  profile: CustomerStaffProfile | undefined;
  className?: string;
}) {
  if (!profile || (!profile.note && !profile.tags.length && !profile.blocked)) return null;
  return (
    <div className={`grid gap-1.5 ${className}`}>
      {profile.blocked || profile.tags.length ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Marcadores do cliente">
          {profile.blocked ? (
            <li className="bg-error-light text-error inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold">
              <Ban className="h-3 w-3" aria-hidden="true" />
              Bloqueado
            </li>
          ) : null}
          {profile.tags.map((tag) => (
            <li
              key={tag}
              className="bg-warning-light text-warning rounded-full px-2 py-0.5 text-xs font-semibold"
            >
              {tag}
            </li>
          ))}
        </ul>
      ) : null}
      {profile.note ? (
        <p className="text-text-secondary flex items-start gap-1.5 text-xs break-words whitespace-pre-line">
          <StickyNote className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{profile.note}</span>
        </p>
      ) : null}
    </div>
  );
}
