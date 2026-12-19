'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Copy, Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ToolDialog } from '@/features/catalog/components/tool-dialog';
import { copyOptionGroupsAction } from '@/features/catalog/catalog-tools-actions';

export interface CopyableProductGroups {
  productId: string;
  productName: string;
  groups: { id: string; title: string; kind: 'STANDARD' | 'SIZE'; optionCount: number }[];
}

/** "Usar grupo de outro produto": copia grupos prontos (ex.: Ponto da carne). */
export function CopyOptionGroupsButton({
  productId,
  sources,
}: {
  productId: string;
  sources: CopyableProductGroups[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  if (sources.length === 0) return null;

  const normalized = query.trim().toLocaleLowerCase('pt-BR');
  const visible = sources.filter(
    (source) =>
      !normalized ||
      source.productName.toLocaleLowerCase('pt-BR').includes(normalized) ||
      source.groups.some((group) => group.title.toLocaleLowerCase('pt-BR').includes(normalized)),
  );

  function toggle(groupId: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  }

  async function apply() {
    setSaving(true);
    const result = await copyOptionGroupsAction(productId, [...selected]);
    setSaving(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    toast.success(
      (result.data.copied === 1 ? '1 grupo copiado.' : `${result.data.copied} grupos copiados.`) +
        (result.data.skippedSize ? ' O tamanho não foi copiado: este produto já tem um.' : ''),
    );
    setSelected(new Set());
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <Button type="button" variant="outline" className="h-12 px-3 xl:h-11" onClick={() => setOpen(true)}>
        <Copy aria-hidden="true" /> Copiar de outro produto
      </Button>
      <ToolDialog
        open={open}
        onOpenChange={setOpen}
        title="Copiar grupos de outro produto"
        description="Escolha os grupos prontos. Eles entram aqui com todas as opções e preços, e depois podem ser editados à parte."
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={apply} disabled={saving || selected.size === 0}>
              {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              Copiar {selected.size || ''} {selected.size === 1 ? 'grupo' : 'grupos'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="relative">
            <Search
              className="text-text-muted absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
              aria-hidden="true"
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar produto ou grupo"
              aria-label="Buscar produto ou grupo"
              className="pl-9"
            />
          </div>
          <ul className="space-y-3">
            {visible.map((source) => (
              <li key={source.productId}>
                <p className="text-text-secondary text-xs font-semibold tracking-wide uppercase">
                  {source.productName}
                </p>
                <ul className="mt-1 space-y-1">
                  {source.groups.map((group) => (
                    <li key={group.id}>
                      <label className="hover:bg-surface-secondary flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2">
                        <input
                          type="checkbox"
                          checked={selected.has(group.id)}
                          onChange={() => toggle(group.id)}
                          className="h-4 w-4"
                        />
                        <span className="text-text-primary text-sm font-medium">{group.title}</span>
                        <span className="text-text-secondary text-xs">
                          {group.kind === 'SIZE' ? 'Tamanho · ' : ''}
                          {group.optionCount} {group.optionCount === 1 ? 'opção' : 'opções'}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      </ToolDialog>
    </>
  );
}
