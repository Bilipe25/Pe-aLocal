'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { useAiScope } from '../scope';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Camera, Loader2 } from 'lucide-react';
import { AiMark } from '@/features/ai/components/ai-mark';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { AI_MENU_IMPORT_MAX_CHARS, type MenuImportRow } from '@/domain/ai/catalog-assist';
import { extractMenuFromTextAction } from '@/features/ai/catalog-actions';
import { importCatalogAction } from '@/features/catalog/catalog-tools-actions';
import { ToolDialog } from '@/features/catalog/components/tool-dialog';
import { formatCurrency } from '@/lib/utils';

/** Foto reduzida no aparelho: sobe rápido e gasta menos IA para ler. */
async function shrinkPhoto(file: File): Promise<Blob> {
  if (typeof createImageBitmap !== 'function') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85),
    );
    return blob ?? file;
  } catch {
    return file;
  }
}

async function readMenuFile(file: File, storeId: string) {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const body = new FormData();
  if (isPdf) {
    body.set('file', file, file.name);
  } else {
    body.set('file', await shrinkPhoto(file), 'cardapio.jpg');
  }
  const response = await fetch('/api/tenant/ai/menu-file', {
    method: 'POST',
    headers: { 'x-store-id': storeId },
    body,
  });
  const data = (await response.json().catch(() => null)) as {
    text?: string;
    truncated?: boolean;
    source?: 'pdf' | 'photo';
    message?: string;
  } | null;
  if (!response.ok || !data?.text) {
    throw new Error(data?.message ?? 'Não foi possível ler o arquivo. Tente de novo.');
  }
  return { text: data.text, truncated: Boolean(data.truncated), source: data.source ?? 'photo' };
}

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
  const { storeId, photo, pdf } = useAiScope();
  const router = useRouter();
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Array<MenuImportRow & { selected: boolean }> | null>(null);
  const [skippedLines, setSkippedLines] = useState(0);
  const [visible, setVisible] = useState(false);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [readingFile, setReadingFile] = useState<'photo' | 'pdf' | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    setReadingFile(isPdf ? 'pdf' : 'photo');
    try {
      if (isPdf ? !pdf : !photo)
        throw new Error('Formato indisponível neste ambiente. Cole o texto do cardápio.');
      const result = await readMenuFile(file, storeId);
      setText(result.text);
      toast.success(
        result.truncated
          ? 'Cardápio lido. Ele é grande: veio a primeira parte. Confira e organize; depois envie o resto.'
          : 'Cardápio lido. Confira o texto e toque em “Organizar com IA”.',
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível ler o arquivo.');
    } finally {
      setReadingFile(null);
    }
  }

  const selected = rows?.filter((row) => row.selected) ?? [];
  const unverified = rows?.filter((row) => !row.priceInText).length ?? 0;

  async function organize() {
    setReading(true);
    const result = await extractMenuFromTextAction({ text }, storeId).catch(() => ({
      success: false as const,
      error: { message: 'Falha na conexão. Confira os dados antes de repetir.' },
    }));
    setReading(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    setSkippedLines(result.data.skippedLines);
    setRows(result.data.rows.map((row) => ({ ...row, selected: row.priceInText })));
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
      { visible, storeId },
    ).catch(() => ({
      success: false as const,
      error: { message: 'Falha na conexão. Confira os dados antes de repetir.' },
    }));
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
      title="Importar cardápio com IA"
      description="Envie uma foto ou PDF do cardápio, ou cole o texto do WhatsApp ou do site. A IA organiza em categorias, produtos e preços para você conferir antes de importar."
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
            <Button
              onClick={organize}
              disabled={reading || readingFile !== null || text.trim().length < 20}
            >
              {reading ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <AiMark aria-hidden="true" />
              )}
              {reading ? 'Organizando… (até 1 minuto)' : 'Organizar com IA'}
            </Button>
          </>
        )
      }
    >
      {!rows ? (
        <div className="space-y-3">
          <div className="border-brand-200 bg-brand-50/60 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed p-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold">Tem o cardápio impresso ou em PDF?</p>
              <p className="text-text-secondary text-xs">
                A IA copia o texto para você conferir aqui embaixo. Foto nítida, de frente e com boa
                luz.
              </p>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept={[photo ? 'image/jpeg,image/png,image/webp' : '', pdf ? 'application/pdf' : '']
                .filter(Boolean)
                .join(',')}
              className="sr-only"
              onChange={onFile}
              tabIndex={-1}
              aria-hidden="true"
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => fileRef.current?.click()}
              disabled={(!photo && !pdf) || readingFile !== null || reading}
            >
              {readingFile ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <Camera aria-hidden="true" />
              )}
              {readingFile === 'photo'
                ? 'Lendo a foto… (até 1 minuto)'
                : readingFile === 'pdf'
                  ? 'Lendo o PDF…'
                  : 'Enviar foto ou PDF'}
            </Button>
          </div>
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
