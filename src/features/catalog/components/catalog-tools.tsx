'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Download,
  FileSpreadsheet,
  LayoutTemplate,
  Loader2,
  PauseCircle,
  Percent,
  Plus,
  PenLine,
  Search,
  ClipboardCheck,
  Upload,
  Wrench,
} from 'lucide-react';
import { AiMark } from '@/features/ai/components/ai-mark';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AiMenuImportTool } from '@/features/ai/components/ai-menu-import';
import { ToolDialog } from '@/features/catalog/components/tool-dialog';
import { ToolMenu, type ToolMenuItem } from '@/features/catalog/components/tool-menu';
import {
  applyCatalogTemplateAction,
  bulkAdjustPricesAction,
  importCatalogAction,
  listStoreOptionsByNameAction,
  setOptionAvailabilityByNameAction,
  type StoreOptionSummary,
} from '@/features/catalog/catalog-tools-actions';
import { adjustPriceCents, type PriceRounding } from '@/domain/catalog/price-adjust';
import {
  CATALOG_IMPORT_TEMPLATE,
  parseCatalogImport,
  type CatalogImportParseResult,
} from '@/domain/catalog/csv-import';
import { CATALOG_TEMPLATES } from '@/domain/catalog/templates';
import { formatCurrency } from '@/lib/utils';

interface ToolCategory {
  id: string;
  name: string;
}

interface ToolProduct {
  name?: string;
  basePrice: number;
  category: { id: string };
}

// =============================================================================
// Reajuste de preços
// =============================================================================

export function BulkPriceTool({
  open,
  onOpenChange,
  categories,
  products,
  lockedCategory,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: ToolCategory[];
  products: ToolProduct[];
  /** Aberto a partir de uma categoria: reajusta só ela, sem escolher. */
  lockedCategory?: ToolCategory;
}) {
  const router = useRouter();
  const [categoryId, setCategoryId] = useState(lockedCategory?.id ?? '');
  const [direction, setDirection] = useState<'up' | 'down'>('up');
  const [percentText, setPercentText] = useState('10');
  const [rounding, setRounding] = useState<PriceRounding>('NONE');
  const [saving, setSaving] = useState(false);

  const percent = Number(percentText.replace(',', '.'));
  const signedPercent = direction === 'up' ? percent : -percent;
  const valid =
    Number.isFinite(percent) && percent > 0 && percent <= (direction === 'up' ? 200 : 90);
  const affected = products.filter(
    (product) => product.basePrice > 0 && (!categoryId || product.category.id === categoryId),
  );
  const example = affected[0]?.basePrice ?? 2990;
  const namedExamples = affected.filter((product) => product.name).slice(0, 3);

  async function apply() {
    setSaving(true);
    const result = await bulkAdjustPricesAction({
      categoryId: categoryId || null,
      percent: signedPercent,
      rounding,
    });
    setSaving(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    toast.success(
      result.data.updated === 1
        ? '1 preço atualizado.'
        : `${result.data.updated} preços atualizados.`,
    );
    onOpenChange(false);
    router.refresh();
  }

  return (
    <ToolDialog
      open={open}
      onOpenChange={onOpenChange}
      title={lockedCategory ? `Reajustar preços de ${lockedCategory.name}` : 'Reajustar preços'}
      description="Muda o preço base de vários produtos de uma vez. Os adicionais não mudam."
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={apply} disabled={!valid || saving || affected.length === 0}>
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            Reajustar {affected.length} {affected.length === 1 ? 'produto' : 'produtos'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {lockedCategory ? null : (
          <div className="space-y-1.5">
            <Label htmlFor="bulk-category">Quais produtos</Label>
            <select
              id="bulk-category"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              className="border-border bg-surface text-text-primary h-11 w-full rounded-lg border px-3 text-sm"
            >
              <option value="">Todo o cardápio</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="bulk-direction">Ajuste</Label>
            <select
              id="bulk-direction"
              value={direction}
              onChange={(event) => setDirection(event.target.value as 'up' | 'down')}
              className="border-border bg-surface text-text-primary block h-11 rounded-lg border px-3 text-sm"
            >
              <option value="up">Aumentar</option>
              <option value="down">Diminuir</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-percent">Percentual</Label>
            <div className="flex items-center gap-1">
              <Input
                id="bulk-percent"
                inputMode="decimal"
                value={percentText}
                onChange={(event) => setPercentText(event.target.value)}
                className="w-24"
              />
              <span className="text-text-secondary">%</span>
            </div>
          </div>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={rounding === 'END_90'}
            onChange={(event) => setRounding(event.target.checked ? 'END_90' : 'NONE')}
            className="h-4 w-4"
          />
          Arredondar para terminar em ,90
        </label>
        {valid && namedExamples.length > 0 ? (
          <ul
            className="bg-surface-secondary divide-border divide-y rounded-lg px-3 text-sm"
            aria-label="Prévia dos novos preços"
          >
            {namedExamples.map((product, index) => (
              <li key={`${product.name}-${index}`} className="flex items-center gap-2 py-2">
                <span className="text-text-secondary min-w-0 flex-1 truncate">{product.name}</span>
                <span className="text-text-muted font-mono text-xs line-through">
                  {formatCurrency(product.basePrice)}
                </span>
                <strong className="text-text-primary font-mono">
                  {formatCurrency(adjustPriceCents(product.basePrice, signedPercent, rounding))}
                </strong>
              </li>
            ))}
            {affected.length > namedExamples.length ? (
              <li className="text-text-muted py-2 text-xs">
                e mais {affected.length - namedExamples.length}{' '}
                {affected.length - namedExamples.length === 1 ? 'produto' : 'produtos'}
              </li>
            ) : null}
          </ul>
        ) : valid ? (
          <p className="bg-surface-secondary text-text-secondary rounded-lg px-3 py-2 text-sm">
            Exemplo: {formatCurrency(example)} vira{' '}
            <strong className="text-text-primary">
              {formatCurrency(adjustPriceCents(example, signedPercent, rounding))}
            </strong>
            .
          </p>
        ) : (
          <p className="text-error text-sm">
            Informe um percentual entre 1 e {direction === 'up' ? 200 : 90}.
          </p>
        )}
      </div>
    </ToolDialog>
  );
}

// =============================================================================
// Pausar adicional em todos os produtos
// =============================================================================

function PauseOptionTool({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [options, setOptions] = useState<StoreOptionSummary[] | null>(null);
  const [query, setQuery] = useState('');
  const [busyName, setBusyName] = useState<string | null>(null);

  // Recarrega a lista toda vez que a janela abre.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listStoreOptionsByNameAction()
      .then((list) => {
        if (!cancelled) setOptions(list);
      })
      .catch(() => {
        if (cancelled) return;
        toast.error('Não foi possível carregar os adicionais.');
        setOptions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  async function toggle(option: StoreOptionSummary) {
    const makeAvailable = option.unavailable > 0;
    setBusyName(option.name);
    const result = await setOptionAvailabilityByNameAction(option.name, makeAvailable);
    setBusyName(null);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    toast.success(
      makeAvailable
        ? `${option.name} voltou em ${result.data.updated} ${result.data.updated === 1 ? 'produto' : 'produtos'}.`
        : `${option.name} pausado em ${result.data.updated} ${result.data.updated === 1 ? 'produto' : 'produtos'}.`,
    );
    setOptions(
      (current) =>
        current?.map((item) =>
          item.name === option.name
            ? { ...item, unavailable: makeAvailable ? 0 : item.total }
            : item,
        ) ?? null,
    );
    router.refresh();
  }

  const normalized = query.trim().toLocaleLowerCase('pt-BR');
  const visible = (options ?? []).filter((option) =>
    option.name.toLocaleLowerCase('pt-BR').includes(normalized),
  );

  return (
    <ToolDialog
      open={open}
      onOpenChange={(next) => {
        // Ao fechar, limpa a lista para a próxima abertura buscar de novo.
        if (!next) setOptions(null);
        onOpenChange(next);
      }}
      title="Pausar adicional"
      description="Acabou o bacon? Pause o adicional em todos os produtos de uma vez e reative quando chegar."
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
            placeholder="Buscar adicional"
            aria-label="Buscar adicional"
            className="pl-9"
          />
        </div>
        {options === null ? (
          <p className="text-text-secondary flex items-center gap-2 py-6 text-sm">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Carregando…
          </p>
        ) : visible.length === 0 ? (
          <p className="text-text-secondary py-6 text-sm">
            {options.length === 0
              ? 'Nenhum adicional cadastrado ainda.'
              : 'Nenhum adicional com esse nome.'}
          </p>
        ) : (
          <ul className="divide-border divide-y">
            {visible.map((option) => {
              const paused = option.unavailable > 0;
              return (
                <li key={option.name} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="text-text-primary block text-sm font-medium break-words">
                      {option.name}
                    </span>
                    <span className="text-text-secondary text-xs">
                      {option.total === 1 ? 'Em 1 produto' : `Em ${option.total} produtos`}
                      {paused ? ` · pausado em ${option.unavailable}` : ''}
                    </span>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant={paused ? 'default' : 'outline'}
                    disabled={busyName !== null}
                    onClick={() => toggle(option)}
                  >
                    {busyName === option.name ? (
                      <Loader2 className="animate-spin" aria-hidden="true" />
                    ) : null}
                    {paused ? 'Reativar' : 'Pausar'}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </ToolDialog>
  );
}

// =============================================================================
// Importar planilha
// =============================================================================

function downloadTemplate() {
  const blob = new Blob(['﻿' + CATALOG_IMPORT_TEMPLATE], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'modelo-cardapio.csv';
  link.click();
  URL.revokeObjectURL(url);
}

export function ImportTool({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [visible, setVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const parsed: CatalogImportParseResult = useMemo(() => parseCatalogImport(text), [text]);

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024) {
      toast.error('A planilha deve ter no máximo 1 MB.');
      return;
    }
    const buffer = await file.arrayBuffer();
    // Excel brasileiro costuma salvar CSV em Windows-1252; tenta UTF-8 primeiro.
    let content = new TextDecoder('utf-8').decode(buffer);
    if (content.includes('�')) content = new TextDecoder('windows-1252').decode(buffer);
    setText(content);
  }

  async function apply() {
    setSaving(true);
    const result = await importCatalogAction(
      parsed.rows.map(({ category, name, description, priceCents }) => ({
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
    onOpenChange(false);
    router.refresh();
  }

  return (
    <ToolDialog
      open={open}
      onOpenChange={onOpenChange}
      wide
      title="Importar cardápio por planilha"
      description="Colunas: Categoria, Produto, Descrição (opcional) e Preço. Categorias que não existem são criadas."
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={apply} disabled={saving || parsed.rows.length === 0}>
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            Importar {parsed.rows.length} {parsed.rows.length === 1 ? 'produto' : 'produtos'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={downloadTemplate}>
            <Download aria-hidden="true" /> Baixar modelo
          </Button>
          <label className="border-border hover:bg-surface-secondary inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-medium">
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" /> Escolher arquivo CSV
            <input
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              className="sr-only"
              onChange={handleFile}
            />
          </label>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="import-text">
            Ou cole aqui as linhas da planilha (Excel ou Google Planilhas)
          </Label>
          <textarea
            id="import-text"
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={6}
            placeholder={
              'Categoria;Produto;Descrição;Preço\nLanches;X-Burguer;Pão, carne e queijo;24,90'
            }
            className="border-border bg-surface text-text-primary w-full rounded-lg border p-3 font-mono text-xs"
          />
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
        {parsed.errors.length > 0 ? (
          <div className="bg-warning-light rounded-lg px-3 py-2 text-sm">
            <p className="text-text-primary font-medium">
              {parsed.errors.length === 1
                ? '1 linha com problema (não será importada):'
                : `${parsed.errors.length} linhas com problema (não serão importadas):`}
            </p>
            <ul className="text-text-secondary mt-1 list-disc pl-5 text-xs">
              {parsed.errors.slice(0, 8).map((error) => (
                <li key={`${error.line}-${error.message}`}>
                  Linha {error.line}: {error.message}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {parsed.rows.length > 0 ? (
          <div className="border-border overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-secondary text-text-secondary">
                <tr>
                  <th className="px-3 py-2 font-medium">Categoria</th>
                  <th className="px-3 py-2 font-medium">Produto</th>
                  <th className="px-3 py-2 text-right font-medium">Preço</th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {parsed.rows.slice(0, 50).map((row) => (
                  <tr key={row.line}>
                    <td className="px-3 py-1.5">{row.category}</td>
                    <td className="px-3 py-1.5">
                      <span className="text-text-primary font-medium">{row.name}</span>
                      {row.description ? (
                        <span className="text-text-secondary block">{row.description}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono">
                      {formatCurrency(row.priceCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {parsed.rows.length > 50 ? (
              <p className="text-text-secondary px-3 py-2 text-xs">
                E mais {parsed.rows.length - 50} produtos.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </ToolDialog>
  );
}

// =============================================================================
// Modelos por segmento
// =============================================================================

export function TemplateTool({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [busyKey, setBusyKey] = useState<string | null>(null);

  async function apply(key: string, label: string) {
    setBusyKey(key);
    const result = await applyCatalogTemplateAction(key);
    setBusyKey(null);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    toast.success(
      `Modelo ${label} criado com ${result.data.products} produtos ocultos. Revise os preços e mostre no cardápio.`,
    );
    onOpenChange(false);
    router.refresh();
  }

  return (
    <ToolDialog
      open={open}
      onOpenChange={onOpenChange}
      wide
      title="Começar com um modelo"
      description="Cria categorias, produtos e adicionais de exemplo. Tudo entra oculto para você ajustar nomes e preços antes de mostrar."
    >
      <ul className="grid gap-3 sm:grid-cols-2">
        {CATALOG_TEMPLATES.map((template) => {
          const productCount = template.categories.reduce(
            (sum, category) => sum + category.products.length,
            0,
          );
          return (
            <li key={template.key} className="border-border flex flex-col rounded-xl border p-4">
              <span className="text-text-primary font-semibold">{template.label}</span>
              <span className="text-text-secondary mt-1 flex-1 text-sm">
                {template.description}
              </span>
              <span className="text-text-muted mt-2 text-xs">
                {template.categories.map((category) => category.name).join(' · ')} · {productCount}{' '}
                produtos
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3 self-start"
                disabled={busyKey !== null}
                onClick={() => apply(template.key, template.label)}
              >
                {busyKey === template.key ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : null}
                Usar este modelo
              </Button>
            </li>
          );
        })}
      </ul>
    </ToolDialog>
  );
}

// =============================================================================
// Barra de ferramentas e início do catálogo vazio
// =============================================================================

type ToolKey = 'prices' | 'pause' | 'import' | 'ai-import' | 'template';

interface CatalogToolsOptions {
  categories: ToolCategory[];
  products: ToolProduct[];
  canManageCatalog: boolean;
  canManageAvailability: boolean;
  /** Assistente de IA configurado (importar de texto). */
  aiAvailable?: boolean;
}

/**
 * Itens de Ferramentas e IA, mais as janelas que eles abrem. Usado pela barra
 * do computador e pelo menu ⋯ do celular, que mostram os mesmos itens.
 */
export function useCatalogTools({
  categories,
  products,
  canManageCatalog,
  canManageAvailability,
  aiAvailable = false,
}: CatalogToolsOptions) {
  const [openTool, setOpenTool] = useState<ToolKey | null>(null);
  const setOpen = (key: ToolKey) => (open: boolean) => setOpenTool(open ? key : null);

  const tools = (
    [
      canManageCatalog && {
        key: 'prices',
        label: 'Reajustar preços',
        description: 'Muda o preço de vários produtos de uma vez.',
        icon: Percent,
        onSelect: () => setOpenTool('prices'),
      },
      canManageAvailability && {
        key: 'pause',
        label: 'Pausar adicional',
        description: 'Tira um adicional de todos os produtos que o usam.',
        icon: PauseCircle,
        onSelect: () => setOpenTool('pause'),
      },
      canManageCatalog && {
        key: 'import',
        label: 'Importar planilha',
        description: 'Cole do Excel ou do Google Planilhas.',
        icon: FileSpreadsheet,
        onSelect: () => setOpenTool('import'),
      },
      canManageCatalog && {
        key: 'template',
        label: 'Usar modelo',
        description: 'Categorias e adicionais prontos para o seu tipo de loja.',
        icon: LayoutTemplate,
        onSelect: () => setOpenTool('template'),
      },
      // Sem IA, a revisão (que não depende dela) fica aqui.
      canManageCatalog &&
        !aiAvailable && {
          key: 'review',
          label: 'Revisar cardápio',
          description: 'O que falta: fotos, descrições, nomes e categorias.',
          icon: ClipboardCheck,
          href: '/dashboard/catalog/review',
        },
    ] as Array<ToolMenuItem | false>
  ).filter((item): item is ToolMenuItem => item !== false);

  const aiTools: ToolMenuItem[] =
    canManageCatalog && aiAvailable
      ? [
          {
            key: 'ai-import',
            label: 'Importar cardápio',
            description: 'Foto, PDF ou texto do WhatsApp: a IA organiza produtos e preços.',
            icon: Upload,
            onSelect: () => setOpenTool('ai-import'),
          },
          {
            key: 'review',
            label: 'Revisar cardápio',
            description: 'O que falta para vender mais: fotos, descrições e nomes.',
            icon: ClipboardCheck,
            href: '/dashboard/catalog/review',
          },
          {
            key: 'descriptions',
            label: 'Escrever descrições',
            description: 'A IA sugere descrições para os produtos que estão sem.',
            icon: PenLine,
            href: '/dashboard/catalog/review#descricoes-ia',
          },
        ]
      : [];

  const dialogs = (
    <>
      <BulkPriceTool
        open={openTool === 'prices'}
        onOpenChange={setOpen('prices')}
        categories={categories}
        products={products}
      />
      <PauseOptionTool open={openTool === 'pause'} onOpenChange={setOpen('pause')} />
      <ImportTool open={openTool === 'import'} onOpenChange={setOpen('import')} />
      {aiAvailable ? (
        <AiMenuImportTool open={openTool === 'ai-import'} onOpenChange={setOpen('ai-import')} />
      ) : null}
      <TemplateTool open={openTool === 'template'} onOpenChange={setOpen('template')} />
    </>
  );

  return { tools, aiTools, dialogs };
}

export function CatalogToolsBar(props: CatalogToolsOptions) {
  const { tools, aiTools, dialogs } = useCatalogTools(props);
  if (!props.canManageCatalog && !props.canManageAvailability) return null;

  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Ações rápidas">
      <ToolMenu
        label="Ferramentas"
        icon={<Wrench aria-hidden="true" />}
        items={tools}
        triggerClassName="text-text-primary hover:bg-surface-secondary"
      />
      <ToolMenu
        label="IA"
        icon={<AiMark aria-hidden="true" />}
        items={aiTools}
        triggerClassName="border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100 border"
      />
      {dialogs}
    </div>
  );
}

/** Catálogo vazio: três jeitos de começar. */
export function CatalogStartOptions({ aiAvailable = false }: { aiAvailable?: boolean }) {
  const [openTool, setOpenTool] = useState<'import' | 'ai-import' | 'template' | null>(null);
  return (
    <section className="border-border bg-surface rounded-xl border p-5 sm:p-6">
      <h2 className="text-text-primary text-lg font-semibold">Como você quer montar o cardápio?</h2>
      <p className="text-text-secondary mt-1 text-sm">
        Escolha um ponto de partida. Dá para mudar tudo depois.
      </p>
      <div
        className={`mt-4 grid gap-3 ${aiAvailable ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'}`}
      >
        <button
          type="button"
          onClick={() => setOpenTool('template')}
          className="border-border hover:border-brand-400 hover:bg-surface-secondary flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors"
        >
          <LayoutTemplate className="text-brand-600 h-6 w-6" aria-hidden="true" />
          <span className="text-text-primary font-semibold">Usar um modelo</span>
          <span className="text-text-secondary text-sm">
            Hamburgueria, pizzaria, açaí ou marmitaria, com adicionais prontos.
          </span>
        </button>
        <button
          type="button"
          onClick={() => setOpenTool('import')}
          className="border-border hover:border-brand-400 hover:bg-surface-secondary flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors"
        >
          <FileSpreadsheet className="text-brand-600 h-6 w-6" aria-hidden="true" />
          <span className="text-text-primary font-semibold">Importar planilha</span>
          <span className="text-text-secondary text-sm">
            Cole do Excel ou do Google Planilhas: categoria, produto e preço.
          </span>
        </button>
        {aiAvailable ? (
          <button
            type="button"
            onClick={() => setOpenTool('ai-import')}
            className="border-border hover:border-brand-400 hover:bg-surface-secondary flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors"
          >
            <AiMark className="text-brand-600 h-6 w-6" aria-hidden="true" />
            <span className="text-text-primary font-semibold">Importar o cardápio com IA</span>
            <span className="text-text-secondary text-sm">
              Envie uma foto ou PDF, ou cole o texto do WhatsApp. A IA organiza produtos e preços.
            </span>
          </button>
        ) : null}
        <Link
          href="/dashboard/catalog/categories/new"
          className="border-border hover:border-brand-400 hover:bg-surface-secondary flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors"
        >
          <Plus className="text-brand-600 h-6 w-6" aria-hidden="true" />
          <span className="text-text-primary font-semibold">Começar do zero</span>
          <span className="text-text-secondary text-sm">Crie a primeira categoria à mão.</span>
        </Link>
      </div>
      <ImportTool
        open={openTool === 'import'}
        onOpenChange={(open) => setOpenTool(open ? 'import' : null)}
      />
      {aiAvailable ? (
        <AiMenuImportTool
          open={openTool === 'ai-import'}
          onOpenChange={(open) => setOpenTool(open ? 'ai-import' : null)}
        />
      ) : null}
      <TemplateTool
        open={openTool === 'template'}
        onOpenChange={(open) => setOpenTool(open ? 'template' : null)}
      />
    </section>
  );
}
