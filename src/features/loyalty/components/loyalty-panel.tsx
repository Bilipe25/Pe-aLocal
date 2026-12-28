'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { Gift, LoaderCircle } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';

import { Button } from '@/components/ui/button';
import { saveLoyaltyProgramAction, setLoyaltyActiveAction } from '@/features/loyalty/actions';
import {
  CARD,
  COLUMNS,
  CustomerPreview,
  MAIN,
  PAGE,
  PAGE_TITLE,
  PresetOption,
  PrizeCost,
  ProductField,
  SaveError,
  SIDE,
} from '@/features/loyalty/components/loyalty-fields';
import { FIELD_IDS, LoyaltyRuleEditor } from '@/features/loyalty/components/loyalty-rule-editor';
import {
  buildInput,
  connectionError,
  draftCost,
  draftFromProgram,
  draftPreview,
  presetDraft,
  programSummary,
  validateDraft,
  type LoyaltyDraft,
  type LoyaltyFieldErrors,
  type LoyaltyPreset,
  type LoyaltyProductOption,
  type LoyaltyProgramView,
} from '@/features/loyalty/loyalty-draft';
import { fieldErrorsFromDetails } from '@/lib/form-errors';
import { cn, formatCurrency } from '@/lib/utils';

type Metrics = {
  participating: number;
  earned: number;
  used: number;
  available: number;
  expired: number;
  ordersUsing: number;
  benefitValueUsed: number;
};

type Failure = { title: string; detail?: string };

const EDIT_PARAM = 'editar';
const LEAVE_QUESTION = 'Sair sem salvar o que você mudou?';

export function LoyaltyPanel({
  program: publishedProgram,
  canEdit,
  advancedEnabled,
  products,
  posEnabled,
  tableOrdersEnabled,
  averageOrderValue,
  metrics,
}: {
  program: LoyaltyProgramView | null;
  canEdit: boolean;
  advancedEnabled: boolean;
  products: LoyaltyProductOption[];
  /** Sem o PDV na loja, não há onde usar o prêmio no balcão. */
  posEnabled: boolean;
  tableOrdersEnabled: boolean;
  /** Só para o dono, e só quando há pedidos bastantes para a média valer. */
  averageOrderValue: number | null;
  metrics: Metrics;
}) {
  const params = useSearchParams();
  const editing = canEdit && params.get(EDIT_PARAM) === '1';

  // Mostra a regra nova assim que ela é salva. A gravação já devolve a página atualizada,
  // e a regra do servidor assume quando chega.
  const [received, setReceived] = useState(publishedProgram);
  const [program, setProgram] = useState(publishedProgram);
  if (received !== publishedProgram) {
    setReceived(publishedProgram);
    setProgram(publishedProgram);
  }

  const [preset, setPreset] = useState<LoyaltyPreset>('FIXED');
  const [draft, setDraft] = useState(() => draftFromProgram(publishedProgram, advancedEnabled));
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<LoyaltyFieldErrors>({});
  const [failure, setFailure] = useState<Failure | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [turningOn, setTurningOn] = useState(false);
  const [pending, startTransition] = useTransition();
  const guarded = useRef(false);

  useEffect(() => {
    guarded.current = editing && dirty;
  }, [editing, dirty]);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (guarded.current) event.preventDefault();
    };
    const followLink = (event: MouseEvent) => {
      if (!guarded.current || event.defaultPrevented || event.button !== 0) return;
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === '_blank') return;
      if (new URL(link.href).origin !== window.location.origin) return;
      if (window.confirm(LEAVE_QUESTION)) {
        guarded.current = false;
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', followLink, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('click', followLink, true);
    };
  }, []);

  function openEditor() {
    // Depois do "voltar" do celular, o que já tinha sido digitado continua no rascunho.
    if (program && !dirty) setDraft(draftFromProgram(program, advancedEnabled));
    setErrors({});
    setFailure(null);
    setNotice(null);
    window.history.pushState(null, '', `${window.location.pathname}?${EDIT_PARAM}=1`);
  }

  function leaveEditor() {
    window.history.replaceState(null, '', window.location.pathname);
    window.scrollTo({ top: 0 });
  }

  function closeEditor() {
    if (dirty && !window.confirm(LEAVE_QUESTION)) return;
    setDirty(false);
    setErrors({});
    setFailure(null);
    setDraft(
      program ? draftFromProgram(program, advancedEnabled) : presetDraft(preset, advancedEnabled),
    );
    leaveEditor();
  }

  function changeDraft(change: Partial<LoyaltyDraft>, errorField?: string) {
    setDraft((current) => ({ ...current, ...change }));
    setDirty(true);
    setFailure(null);
    setErrors((current) => {
      // Trocar o tipo do prêmio tira os erros dos campos que saíram da tela.
      if (change.rewardType) return {};
      if (!errorField || !current[errorField]) return current;
      const next = { ...current };
      delete next[errorField];
      return next;
    });
  }

  function choosePreset(next: LoyaltyPreset) {
    setPreset(next);
    setDraft(presetDraft(next, advancedEnabled));
    setDirty(false);
    setErrors({});
    setFailure(null);
  }

  function showErrors(next: LoyaltyFieldErrors, title: string) {
    setErrors(next);
    setFailure({ title });
    const id = Object.keys(next)
      .map((field) => FIELD_IDS[field])
      .find(Boolean);
    if (id) requestAnimationFrame(() => document.getElementById(id)?.focus());
  }

  function save() {
    const next = { ...draft, isActive: program ? program.isActive : true };
    const localErrors = validateDraft(next, advancedEnabled, products);
    if (Object.keys(localErrors).length > 0) {
      // Na primeira tela só o produto aparece; os outros campos estão no ajuste.
      if (!editing && (dirty || !localErrors.freeProductId)) openEditor();
      showErrors(localErrors, 'Confira os campos marcados. Nada foi salvo ainda.');
      return;
    }
    const input = buildInput(next, advancedEnabled);
    setFailure(null);
    startTransition(async () => {
      let result;
      try {
        result = await saveLoyaltyProgramAction(input);
      } catch {
        setFailure({
          ...connectionError('A regra não foi salva.'),
          detail: `O que você preencheu continua aqui. Toque em ${program ? 'Salvar' : 'Ligar fidelidade'} de novo.`,
        });
        return;
      }
      if (!result.success) {
        showErrors(fieldErrorsFromDetails(result.error.details), result.error.message);
        return;
      }
      const product = products.find((candidate) => candidate.id === input.freeProductId);
      setProgram({
        requiredOrders: next.requiredOrders,
        rewardType: next.rewardType,
        rewardValue: input.rewardValue ?? null,
        percentageBasisPoints: input.percentageBasisPoints ?? null,
        maximumDiscountValue: input.maximumDiscountValue ?? null,
        freeProductId: input.freeProductId ?? null,
        freeProductNameSnapshot: product?.name ?? null,
        validityDays: input.validityDays ?? null,
        minimumOrderValue: input.minimumOrderValue,
        minimumEarningValue: input.minimumEarningValue,
        counterRedemptionEnabled: input.counterRedemptionEnabled,
        dineInEarningEnabled: input.dineInEarningEnabled,
        isActive: next.isActive,
      });
      setDirty(false);
      setErrors({});
      setNotice(program ? 'Regra salva.' : 'Fidelidade ligada.');
      if (editing) leaveEditor();
    });
  }

  function setActive(isActive: boolean) {
    setFailure(null);
    setNotice(null);
    setTurningOn(isActive);
    startTransition(async () => {
      let result;
      try {
        result = await setLoyaltyActiveAction(isActive);
      } catch {
        setTurningOn(false);
        setPauseOpen(false);
        setFailure(connectionError('Nada mudou na fidelidade.'));
        return;
      }
      setTurningOn(false);
      setPauseOpen(false);
      if (!result.success) {
        const [detail] = Object.values(fieldErrorsFromDetails(result.error.details)).flat();
        setFailure({
          title: isActive ? 'A fidelidade não foi ligada.' : 'A fidelidade não foi pausada.',
          detail: detail ?? result.error.message,
        });
        return;
      }
      setProgram((current) => (current ? { ...current, isActive } : current));
      setNotice(isActive ? 'Fidelidade ligada.' : 'Fidelidade pausada.');
    });
  }

  if (editing) {
    return (
      <LoyaltyRuleEditor
        draft={draft}
        products={products}
        advancedEnabled={advancedEnabled}
        posEnabled={posEnabled}
        tableOrdersEnabled={tableOrdersEnabled}
        averageOrderValue={averageOrderValue}
        firstTime={!program}
        errors={errors}
        failure={failure}
        pending={pending}
        onChange={changeDraft}
        onSave={save}
        onClose={closeEditor}
      />
    );
  }

  const status = !program ? 'Desligada' : program.isActive ? 'Ligada' : 'Pausada';
  const prizeProduct =
    advancedEnabled && program?.rewardType === 'FREE_PRODUCT'
      ? products.find((product) => product.id === program.freeProductId)
      : null;
  const prizeMissing =
    advancedEnabled &&
    program?.rewardType === 'FREE_PRODUCT' &&
    (!prizeProduct || prizeProduct.isSoldOut);
  const outsidePlan = !advancedEnabled && program && program.rewardType !== 'FIXED_DISCOUNT';

  const results = <Results metrics={metrics} active={Boolean(program?.isActive)} />;
  const rule = program ? (
    <div className={SIDE}>
      <RuleCard
        program={program}
        canEdit={canEdit}
        pending={pending}
        turningOn={turningOn}
        onEdit={openEditor}
        onPause={() => setPauseOpen(true)}
        onResume={() => setActive(true)}
      />
      {failure ? <SaveError {...failure} /> : null}
    </div>
  ) : null;

  return (
    <div className={PAGE}>
      <div className="mb-1 flex min-h-11 items-center justify-between gap-3">
        <h1 className={PAGE_TITLE}>Fidelidade</h1>
        <span
          className={cn(
            'rounded-full px-3 py-1.5 text-[0.8125rem] font-semibold',
            program?.isActive
              ? 'bg-success-light text-success'
              : 'bg-surface-tertiary text-text-secondary',
          )}
        >
          {status}
        </span>
      </div>

      <p role="status" className={notice ? 'text-success text-sm font-semibold' : 'sr-only'}>
        {notice}
      </p>
      {program && !program.isActive ? (
        <Warning title="Pedidos novos não estão contando.">
          O que os clientes já juntaram está guardado.
        </Warning>
      ) : null}
      {outsidePlan && program.isActive ? (
        <Warning title="Este prêmio não está no seu plano.">
          Pedidos novos não estão contando. Mude a regra para um desconto em reais.
        </Warning>
      ) : null}
      {prizeMissing ? (
        prizeProduct ? (
          <Warning title={`Produto esgotado: ${program.freeProductNameSnapshot ?? 'prêmio'}`}>
            Enquanto ele não voltar, o cliente não consegue usar o prêmio.
          </Warning>
        ) : (
          <Warning title={`Fora do cardápio: ${program.freeProductNameSnapshot ?? 'prêmio'}`}>
            Escolha outro prêmio em Mudar regra.
          </Warning>
        )
      ) : null}

      {program ? (
        <div className={COLUMNS}>
          {/* No celular, a regra vem antes quando ainda não há resultado para acompanhar. */}
          {program.isActive && metrics.participating > 0 ? (
            <>
              {results}
              {rule}
            </>
          ) : (
            <>
              {rule}
              {results}
            </>
          )}
        </div>
      ) : canEdit ? (
        <div className={COLUMNS}>
          <FirstTime
            // Regra ajustada à mão não é nenhuma das prontas.
            preset={dirty ? null : preset}
            draft={draft}
            products={products}
            advancedEnabled={advancedEnabled}
            errors={errors}
            pending={pending}
            onPreset={choosePreset}
            onProduct={(freeProductId) => {
              setDraft((current) => ({ ...current, freeProductId }));
              setErrors({});
              setFailure(null);
            }}
          />
          <div className={SIDE}>
            <CustomerPreview preview={draftPreview(draft, products)} />
            <PrizeCost cost={draftCost(draft, products, averageOrderValue)} />
            {failure ? <SaveError {...failure} /> : null}
            <div className="grid gap-1">
              <Button
                type="button"
                disabled={pending}
                onClick={save}
                className="h-12 w-full rounded-[0.625rem] text-base"
              >
                {pending ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null}
                {pending ? 'Ligando…' : 'Ligar fidelidade'}
              </Button>
              <Button
                type="button"
                variant="link"
                disabled={pending}
                onClick={openEditor}
                className="min-h-11 w-full"
              >
                Ajustar antes de ligar
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <p className={cn(CARD, 'text-text-secondary')}>
          Só o dono da loja pode ligar a fidelidade.
        </p>
      )}

      <PauseSheet
        open={pauseOpen}
        pending={pending}
        onOpenChange={(open) => !pending && setPauseOpen(open)}
        onConfirm={() => setActive(false)}
      />
    </div>
  );
}

function Warning({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-warning-light rounded-xl px-3.5 py-3 text-sm wrap-anywhere">
      <p className="font-bold">{title}</p>
      <p>{children}</p>
    </div>
  );
}

function RuleCard({
  program,
  canEdit,
  pending,
  turningOn,
  onEdit,
  onPause,
  onResume,
}: {
  program: LoyaltyProgramView;
  canEdit: boolean;
  pending: boolean;
  turningOn: boolean;
  onEdit: () => void;
  onPause: () => void;
  onResume: () => void;
}) {
  const summary = programSummary(program);
  return (
    <section
      aria-label="Regra da fidelidade"
      className={cn(CARD, canEdit && 'md:max-lg:flex md:max-lg:items-center md:max-lg:gap-5')}
    >
      <div className="flex gap-3 md:max-lg:flex-1">
        <Gift className="text-brand-600 mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <div className="min-w-0 wrap-anywhere">
          <p className="mb-1 text-[1.0625rem] leading-snug font-bold">{summary.promise}</p>
          <p className="text-text-secondary text-sm">{summary.usage}</p>
          {summary.earning ? (
            <p className="text-text-secondary text-sm">{summary.earning}</p>
          ) : null}
        </div>
      </div>
      {canEdit ? (
        <div className="mt-3.5 grid grid-cols-2 gap-2 md:max-lg:mt-0 md:max-lg:w-72 md:max-lg:shrink-0">
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={onEdit}
            className="h-11 rounded-[0.625rem] text-[0.9375rem]"
          >
            Mudar regra
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={program.isActive ? onPause : onResume}
            className="h-11 rounded-[0.625rem] text-[0.9375rem]"
          >
            {program.isActive ? 'Pausar' : turningOn ? 'Ligando…' : 'Ligar'}
          </Button>
        </div>
      ) : (
        <p className="border-border text-text-secondary mt-3.5 border-t pt-3 text-sm">
          Só o dono da loja pode mudar a regra.
        </p>
      )}
    </section>
  );
}

function Results({ metrics, active }: { metrics: Metrics; active: boolean }) {
  if (metrics.participating === 0) {
    return (
      <section aria-labelledby="loyalty-results-title" className={`${CARD} ${MAIN}`}>
        <h2 id="loyalty-results-title" className="text-[1.0625rem] font-bold">
          Resultados
        </h2>
        <p className="text-text-secondary mt-1.5 text-sm">
          Ninguém começou a juntar ainda.
          {active
            ? ' O pedido conta quando o cliente entra na conta dele e a loja conclui o pedido.'
            : ''}
        </p>
      </section>
    );
  }
  const numbers = [
    ['Clientes participando', metrics.participating],
    ['Prêmios ganhos', metrics.earned],
    ['Prêmios usados', metrics.used],
    ['Ainda para usar', metrics.available],
  ] as const;
  return (
    <section aria-labelledby="loyalty-results-title" className={`${CARD} ${MAIN}`}>
      <h2 id="loyalty-results-title" className="text-[1.0625rem] font-bold">
        Resultados
      </h2>
      <dl className="mt-3 grid grid-cols-2 md:grid-cols-4">
        {numbers.map(([label, value]) => (
          <div
            key={label}
            className="border-border border-t py-3 even:border-l even:pl-4 md:not-first:border-l md:not-first:pl-4"
          >
            <dt className="text-text-secondary text-sm">{label}</dt>
            <dd className="mt-0.5 text-2xl font-semibold tracking-[-0.02em]">{value}</dd>
          </div>
        ))}
        <div className="border-border col-span-2 flex items-baseline justify-between gap-3 border-t py-3 md:pr-4 md:pb-0">
          <dt>
            Descontos dados
            <span className="text-text-secondary block text-sm">
              em {metrics.ordersUsing} {metrics.ordersUsing === 1 ? 'pedido' : 'pedidos'}
            </span>
          </dt>
          <dd className="text-lg font-bold whitespace-nowrap">
            {formatCurrency(metrics.benefitValueUsed)}
          </dd>
        </div>
        <div className="border-border col-span-2 flex items-baseline justify-between gap-3 border-t pt-3 md:border-l md:pl-4">
          <dt>Prêmios que venceram</dt>
          <dd className="text-lg font-bold">{metrics.expired}</dd>
        </div>
      </dl>
    </section>
  );
}

function FirstTime({
  preset,
  draft,
  products,
  advancedEnabled,
  errors,
  pending,
  onPreset,
  onProduct,
}: {
  preset: LoyaltyPreset | null;
  draft: LoyaltyDraft;
  products: LoyaltyProductOption[];
  advancedEnabled: boolean;
  errors: LoyaltyFieldErrors;
  pending: boolean;
  onPreset: (preset: LoyaltyPreset) => void;
  onProduct: (productId: string) => void;
}) {
  const hasProduct = products.some((product) => !product.isSoldOut);
  return (
    <fieldset disabled={pending} className={`${CARD} ${MAIN}`}>
      <legend className="float-left mb-2 w-full text-[1.0625rem] font-bold">
        Escolha o prêmio de quem volta
      </legend>
      <div className={cn('clear-both grid gap-2', advancedEnabled && 'md:grid-cols-3')}>
        <PresetOption
          name="loyalty-preset"
          title={`${formatCurrency(1_000)} de desconto`}
          description="A cada 5 pedidos"
          checked={preset === 'FIXED'}
          onSelect={() => onPreset('FIXED')}
        />
        {advancedEnabled ? (
          <>
            <PresetOption
              name="loyalty-preset"
              title="Um produto grátis"
              description={
                hasProduct
                  ? 'A cada 5 pedidos, você escolhe o produto'
                  : 'Deixe um produto disponível no catálogo para usar'
              }
              checked={preset === 'PRODUCT'}
              disabled={!hasProduct}
              onSelect={() => onPreset('PRODUCT')}
            />
            {preset === 'PRODUCT' ? (
              <div className="py-2 md:order-last md:col-span-full">
                <ProductField
                  id={FIELD_IDS.freeProductId!}
                  value={draft.freeProductId}
                  products={products}
                  onChange={onProduct}
                  errors={errors.freeProductId}
                />
              </div>
            ) : null}
            <PresetOption
              name="loyalty-preset"
              title="15% de desconto"
              description={`A cada 8 pedidos, até ${formatCurrency(2_000)}`}
              checked={preset === 'PERCENT'}
              onSelect={() => onPreset('PERCENT')}
            />
          </>
        ) : null}
      </div>
    </fieldset>
  );
}

function PauseSheet({
  open,
  pending,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  pending: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="panel-backdrop bg-tinta/50 fixed inset-0 z-40" />
        <Dialog.Content
          className="panel-motion panel-motion-sheet bg-surface fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl px-4 pt-5 shadow-lg focus:outline-none sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2 sm:rounded-xl"
          style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
        >
          <Dialog.Title className="text-lg font-bold">Pausar a fidelidade?</Dialog.Title>
          <Dialog.Description className="text-text-secondary mt-2 text-sm">
            Novos pedidos deixam de contar. Ninguém perde o que já juntou, e os prêmios ganhos
            continuam valendo.
          </Dialog.Description>
          <div className="mt-[1.125rem] grid grid-cols-2 gap-2">
            <Dialog.Close asChild>
              <Button variant="outline" disabled={pending} className="h-12 rounded-[0.625rem]">
                Voltar
              </Button>
            </Dialog.Close>
            <Button
              type="button"
              disabled={pending}
              onClick={onConfirm}
              className="h-12 rounded-[0.625rem]"
            >
              {pending ? 'Pausando…' : 'Pausar'}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
