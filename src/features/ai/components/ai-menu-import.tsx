'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Loader2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { AI_MENU_IMPORT_MAX_CHARS, type MenuImportRow } from '@/domain/ai/catalog-assist';
import { extractMenuFromTextAction } from '@/features/ai/catalog-actions';
import { importCatalogAction } from '@/features/catalog/catalog-tools-actions';
import { ToolDialog } from '@/features/catalog/components/tool-dialog';
import { formatCurrency } from '@/lib/utils';

/**
 * Importar o cardápio colando o texto (WhatsApp, PDF, site). A IA só organiza
 * o texto em linhas de planilha; a importação é a mesma da planilha, com
 * prévia, produtos ocultos por padrão e sem duplicar o que já existe.
 */
export function AiMenuImportTool({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Array<MenuImportRow & { selected: boolean }> | null>(null);
  const [skippedLines, setSkippedLines] = useState(0);
  const [visible, setVisible] = useState(false);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);

  const selected = rows?.filter((row) => row.selected) ?? [];
  const unverified = rows?.filter((row) => !row.priceInText).length ?? 0;

  async function organize() {
    setReading(true);
    const result = await extractMenuFromTextAction({ text });
    setReading(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    setSkippedLines(result.data.skippedLines);
    setRows(result.data.rows.map((row) => ({ ...row, selected: true })));
  }

  function toggle(index: number) {
    setRows(
      (current) =>
        current?.map((row, rowIndex) =>
          rowIndex === index ? { ...row, selected: !row.selected } : row,
        ) ?? null,
    );
  }

  function reset() {
    setRows(null);
    setSkippedLines(0);
  }

  async function apply() {
    setSaving(true);
    const result = await importCatalogAction(
      selected.map(({ category, name, description, priceCents }) => ({
        category,
        name,
        description,
        priceCents,
      })),
      { visible },
    );
    setSaving(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    const { created, skipped } = result.data;
    toast.success(
      `${created} ${created === 1 ? 'produto importado' : 'produtos importados'}` +
        (skipped ? ` · ${skipped} já existiam e ficaram como estavam` : '') +
        '.',
    );
    setText('');
    reset();
    onOpenChange(false);
    router.refresh();
  }

  return (
    <ToolDialog
      open={open}
      onOpenChange={onOpenChange}
      wide
      title="Importar cardápio de um texto"
      description="Cole o cardápio do WhatsApp, de um PDF ou do site. A IA organiza em categorias, produtos e preços para você conferir antes de importar."
      footer={
        rows ? (
          <>
            <Button variant="outline" onClick={reset} disabled={saving}>
              Voltar ao texto
            </Button>
            <Button onClick={apply} disabled={saving || selected.length === 0}>
              {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              Importar {selected.length} {selected.length === 1 ? 'produto' : 'produtos'}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={reading}>
              Cancelar
            </Button>
            <Button onClick={organize} disabled={reading || text.trim().length < 20}>
              {reading ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles aria-hidden="true" />
              )}
              {reading ? 'Organizando… (até 1 minuto)' : 'Organizar com IA'}
            </Button>
          </>
        )
      }
    >
      {!rows ? (
        <div className="space-y-1.5">
          <Label htmlFor="ai-import-text">Texto do cardápio</Label>
          <textarea
            id="ai-import-text"
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={10}
            maxLength={AI_MENU_IMPORT_MAX_CHARS}
            placeholder={
              '🍔 LANCHES\nX-Burguer ....... R$ 18,00\nPão, carne e queijo\nX-Bacon ......... R$ 22,00\n\n🥤 BEBIDAS\nCoca-Cola lata 6,00'
            }
            className="border-border bg-surface text-text-primary w-full rounded-lg border p-3 text-sm"
          />
          <p className="text-text-tertiary flex justify-between gap-2 text-xs">
            <span>Adicionais (bacon extra, borda…) você configura depois em cada produto.</span>
            <span>
              {text.length}/{AI_MENU_IMPORT_MAX_CHARS}
            </span>
          </p>
        </div>
      ) : (
        <div className="space-y-3" aria-live="polite">
          {unverified > 0 ? (
            <p className="bg-warning-light text-text-primary flex gap-2 rounded-lg px-3 py-2 text-sm">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {unverified === 1
                ? '1 preço não aparece igual no texto. Confira a linha marcada.'
                : `${unverified} preços não aparecem iguais no texto. Confira as linhas marcadas.`}
            </p>
          ) : null}
          {skippedLines > 0 ? (
            <p className="text-text-secondary text-xs">
              {skippedLines} {skippedLines === 1 ? 'linha ficou' : 'linhas ficaram'} de fora por não
              ter nome ou preço válido.
            </p>
          ) : null}
          <div className="border-border overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-secondary text-text-secondary">
                <tr>
                  <th className="w-10 px-3 py-2 font-medium">
                    <span className="sr-only">Importar</span>
                  </th>
                  <th className="px-3 py-2 font-medium">Categoria</th>
                  <th className="px-3 py-2 font-medium">Produto</th>
                  <th className="px-3 py-2 text-right font-medium">Preço</th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {rows.map((row, index) => (
                  <tr
                    key={`${row.category}-${row.name}`}
                    className={row.selected ? '' : 'opacity-50'}
                  >
                    <td className="px-3 py-1.5">
                      <input
                        type="checkbox"
                        checked={row.selected}
                        onChange={() => toggle(index)}
                        aria-label={`Importar ${row.name}`}
                        className="h-4 w-4"
                      />
                    </td>
                    <td className="px-3 py-1.5">{row.category}</td>
                    <td className="px-3 py-1.5">
                      <span className="text-text-primary font-medium">{row.name}</span>
                      {row.description ? (
                        <span className="text-text-secondary block">{row.description}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono whitespace-nowrap">
                      {!row.priceInText ? (
                        <AlertTriangle
                          className="text-warning mr-1 inline size-3.5"
                          aria-label="Preço não encontrado no texto"
                        />
                      ) : null}
                      {formatCurrency(row.priceCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={visible}
              onChange={(event) => setVisible(event.target.checked)}
              className="h-4 w-4"
            />
            Já mostrar no cardápio (sem marcar, entram ocultos para você revisar)
          </label>
          <p className="text-text-tertiary text-xs">
            A IA pode errar: confira nomes e preços. Produtos com o mesmo nome na mesma categoria
            não são duplicados.
          </p>
        </div>
      )}
    </ToolDialog>
  );
}
