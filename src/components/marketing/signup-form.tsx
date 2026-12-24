'use client';
import { useInteractive } from '@/components/shared/use-interactive';

import { Eye, EyeOff, MailCheck, ArrowLeft, Store, Check } from 'lucide-react';
import Link from 'next/link';
import { useId, useRef, useState } from 'react';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { trialLabel, type MarketingPlan } from '@/content/marketing';
import {
  STARTER_SEGMENTS,
  STARTER_SEGMENT_LABELS,
  type StarterSegment,
} from '@/content/starter-menus';
import { formatPlanPrice } from '@/domain/billing/site-offer';
import { trackMarketingEvent } from '@/lib/marketing/analytics';
import { getTurnstileToken } from '@/lib/turnstile-client';
import {
  planKeyFromMarketingSlug,
  selfSignupProfileSchema,
  selfSignupSchema,
} from '@/schemas/self-signup';

type FieldName = 'name' | 'email' | 'password' | 'storeName' | 'phone' | 'plan' | 'segment';
type FieldErrors = Partial<Record<FieldName, string>>;

const selectClass =
  'border-border bg-surface text-text-primary focus-visible:ring-brand-500 flex h-11 w-full rounded-lg border px-3 text-base focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none';

interface ApiErrorBody {
  message?: string;
  details?: { field?: string; message?: string }[];
}

function readApiError(body: ApiErrorBody | null) {
  const message = body?.message ?? 'Não foi possível criar sua conta.';
  const fields: FieldErrors = {};
  for (const detail of body?.details ?? []) {
    if (detail.field && detail.message) fields[detail.field as FieldName] ??= detail.message;
  }
  return { message, fields };
}

export function SignupForm({
  plans,
  trialDays,
  defaultPlan,
  defaultSegment,
}: {
  plans: readonly MarketingPlan[];
  trialDays: number;
  defaultPlan: MarketingPlan['slug'];
  defaultSegment?: StarterSegment;
}) {
  const interactive = useInteractive();
  const ids = {
    name: useId(),
    email: useId(),
    password: useId(),
    storeName: useId(),
    phone: useId(),
    plan: useId(),
    segment: useId(),
    error: useId(),
  };
  const [account, setAccount] = useState(false);
  const [shop, setShop] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const [plan, setPlan] = useState<MarketingPlan['slug']>(defaultPlan);
  const selected = plans.find((item) => item.slug === plan)!;

  const turnstileRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [sentTo, setSentTo] = useState<string | null>(null);

  function move(toAccount: boolean, field?: FieldName) {
    setAccount(toAccount);
    setShowPassword(false);
    requestAnimationFrame(() => {
      const target = field ? document.getElementById(ids[field]) : heading.current;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'center' });
    });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const values = {
      name: String(form.get('name') ?? ''),
      email: String(form.get('email') ?? ''),
      password: String(form.get('password') ?? ''),
      storeName: String(form.get('storeName') ?? ''),
      phone: String(form.get('phone') ?? ''),
      plan: planKeyFromMarketingSlug(plan),
      segment: (String(form.get('segment') ?? '') || undefined) as StarterSegment | undefined,
    };
    setFormError(null);
    // Erros de preenchimento aparecem na hora, sem esperar a verificação anti-robô.
    const local = account
      ? selfSignupSchema.safeParse(values)
      : selfSignupProfileSchema.safeParse(values);
    if (!local.success) {
      const fields: FieldErrors = {};
      for (const issue of local.error.issues) {
        const field = issue.path[0] as FieldName | undefined;
        if (field) fields[field] ??= issue.message;
      }
      setFieldErrors(fields);
      setFormError('Revise os campos destacados.');
      const first = Object.keys(fields)[0] as FieldName;
      move(!['storeName', 'phone', 'plan', 'segment'].includes(first), first);
      return;
    }
    setFieldErrors({});
    if (!account) {
      trackMarketingEvent('signup_step', { plan, step: 'account' });
      move(true);
      return;
    }
    setPending(true);
    try {
      const turnstileToken = await getTurnstileToken(turnstileRef.current, 'self-signup');
      const response = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...values, ...(turnstileToken ? { turnstileToken } : {}) }),
      });
      const body = (await response.json().catch(() => null)) as
        (ApiErrorBody & { email?: string }) | null;
      if (!response.ok) {
        const { message, fields } = readApiError(body);
        setFieldErrors(fields);
        const first = Object.keys(fields)[0] as FieldName | undefined;
        if (first) move(!['storeName', 'phone', 'plan', 'segment'].includes(first), first);
        setFormError(message);
        return;
      }
      trackMarketingEvent('signup_submitted', { plan });
      setSentTo(body?.email ?? values.email.trim());
      requestAnimationFrame(() => {
        heading.current?.focus();
        heading.current?.scrollIntoView({ block: 'center' });
      });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Não foi possível criar sua conta.');
    } finally {
      setPending(false);
    }
  }

  if (sentTo) {
    return (
      <div role="status" className="text-center">
        <span className="bg-success-light text-success mx-auto inline-flex h-14 w-14 items-center justify-center rounded-full">
          <MailCheck className="h-7 w-7" aria-hidden="true" />
        </span>
        <h1 ref={heading} tabIndex={-1} className="font-display mt-5 text-3xl font-bold">
          Confirme seu e-mail
        </h1>
        <p className="text-text-secondary mt-3 leading-7">
          Enviamos um link para <strong className="text-text-primary break-all">{sentTo}</strong>.
          Confirme para criar sua loja e iniciar o teste de {trialLabel({ trialDays })}.
        </p>
        <p className="text-text-secondary mt-4 text-sm">
          Depois, o painel vai mostrar como cadastrar o primeiro produto e configurar o recebimento
          de pedidos.
        </p>
        <p className="mt-4 text-sm">
          Não chegou em alguns minutos? Olhe a caixa de spam. Se você já tinha conta,{' '}
          <Link href="/login" className="text-brand-700 font-semibold underline underline-offset-4">
            entre por aqui
          </Link>
          .
        </p>
      </div>
    );
  }

  const describe = (field: FieldName) => (fieldErrors[field] ? `${ids[field]}-erro` : undefined);
  const fieldError = (field: FieldName) =>
    fieldErrors[field] ? (
      <p id={`${ids[field]}-erro`} className="text-error mt-1.5 text-sm">
        {fieldErrors[field]}
      </p>
    ) : null;

  return (
    <form
      method="post"
      onFocus={() => {
        if (!started.current) {
          started.current = true;
          trackMarketingEvent('signup_started', { plan });
        }
      }}
      onSubmit={handleSubmit}
      noValidate
      aria-describedby={formError ? ids.error : undefined}
    >
      <div className="flex items-center justify-between gap-2 text-sm font-semibold">
        {account ? (
          <button
            type="button"
            disabled={!interactive || pending}
            className="flex min-h-11 items-center gap-2"
            onClick={() => {
              setFormError(null);
              move(false);
            }}
          >
            <ArrowLeft size={18} />
            Voltar
          </button>
        ) : (
          <span className="flex items-center gap-1.5 text-[#285b40]">
            <Check size={17} />
            {trialLabel({ trialDays })}, sem cartão
          </span>
        )}
        <span className="text-text-secondary">Etapa {account ? 2 : 1} de 2</span>
      </div>
      <div className="my-4 flex gap-1" aria-hidden>
        <span className="bg-brand-600 h-1 flex-1 rounded-full" />
        <span
          className={
            account ? 'bg-brand-600 h-1 flex-1 rounded-full' : 'bg-border h-1 flex-1 rounded-full'
          }
        />
      </div>
      <h1
        ref={heading}
        tabIndex={-1}
        className="font-display mt-5 text-4xl font-bold tracking-tight"
      >
        {account ? 'Crie seu acesso' : 'Vamos criar sua loja?'}
      </h1>
      <p className="text-text-secondary mt-2">
        {account
          ? 'Use um e-mail que você consiga confirmar.'
          : 'Comece pelo nome que seus clientes conhecem.'}
      </p>
      {account && (
        <div className="mt-5 flex items-center gap-3 rounded-xl bg-[#f4e6d1] p-4">
          <Store className="shrink-0" aria-hidden />
          <div className="min-w-0">
            <strong className="font-display block text-xl break-words">{shop.trim()}</strong>
            <p className="text-sm">
              {selected.name} · {formatPlanPrice(selected.monthlyPriceCents)}/mês após o teste
            </p>
          </div>
        </div>
      )}
      <fieldset hidden={account} disabled={!interactive || pending}>
        <div className="mt-4 rounded-xl bg-[#f4e6d1] p-3">
          <Label htmlFor={ids.plan}>Plano e preço após o teste</Label>
          <select
            id={ids.plan}
            name="plan"
            value={plan}
            disabled={!interactive || pending}
            onChange={(event) => setPlan(event.target.value as MarketingPlan['slug'])}
            className={`${selectClass} mt-1.5`}
          >
            {plans.map((item) => (
              <option key={item.slug} value={item.slug}>
                {item.name}: {formatPlanPrice(item.monthlyPriceCents)}/mês
              </option>
            ))}
          </select>
          <p className="text-text-secondary mt-1.5 text-sm">
            Teste o plano escolhido. Só pague se continuar.
          </p>
        </div>
        <div className="mt-4 grid gap-3">
          <div>
            <Label htmlFor={ids.storeName}>Nome da loja</Label>
            <Input
              id={ids.storeName}
              name="storeName"
              value={shop}
              onChange={(event) => setShop(event.target.value)}
              required
              maxLength={100}
              autoComplete="organization"
              placeholder="Ex.: Burger do Zé"
              className="mt-1.5 h-12 text-base"
              aria-invalid={Boolean(fieldErrors.storeName)}
              aria-describedby={describe('storeName')}
            />
            {fieldError('storeName')}
          </div>
          <div>
            <Label htmlFor={ids.segment}>Qual é o seu tipo de negócio?</Label>
            <select
              id={ids.segment}
              name="segment"
              defaultValue={defaultSegment ?? ''}
              className={`${selectClass} mt-1.5`}
              aria-describedby={`${ids.segment}-ajuda`}
            >
              <option value="">Escolha uma opção</option>
              {STARTER_SEGMENTS.map((segment) => (
                <option key={segment} value={segment}>
                  {STARTER_SEGMENT_LABELS[segment]}
                </option>
              ))}
            </select>
            <p id={`${ids.segment}-ajuda`} className="text-text-secondary mt-1.5 text-sm">
              Sua loja já nasce com um cardápio de exemplo. Você só troca nomes e preços.
            </p>
          </div>
          <div>
            <Label htmlFor={ids.phone}>WhatsApp da loja</Label>
            <Input
              id={ids.phone}
              name="phone"
              type="tel"
              required
              maxLength={20}
              autoComplete="tel-national"
              inputMode="tel"
              placeholder="(79) 99999-9999"
              className="mt-1.5 h-12 text-base"
              aria-invalid={Boolean(fieldErrors.phone)}
              aria-describedby={describe('phone')}
            />
            {fieldError('phone')}
          </div>
        </div>
      </fieldset>
      <fieldset hidden={!account} disabled={!interactive || pending}>
        <div className="mt-4 grid gap-3">
          {' '}
          <div>
            <Label htmlFor={ids.name}>Seu nome</Label>
            <Input
              id={ids.name}
              name="name"
              required
              maxLength={100}
              autoComplete="name"
              className="mt-1.5 h-12 text-base"
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={describe('name')}
            />
            {fieldError('name')}
          </div>
          <div>
            <Label htmlFor={ids.email}>E-mail</Label>
            <Input
              id={ids.email}
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              inputMode="email"
              className="mt-1.5 h-12 text-base"
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={describe('email')}
            />
            {fieldError('email')}
          </div>
          <div>
            <Label htmlFor={ids.password}>Crie uma senha</Label>
            <div className="relative mt-1.5">
              <Input
                id={ids.password}
                name="password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                className="h-12 pr-12 text-base"
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={`${ids.password}-dica${fieldErrors.password ? ` ${ids.password}-erro` : ''}`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                className="text-text-secondary hover:text-text-primary absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center rounded-r-lg"
                aria-label={showPassword ? 'Esconder senha' : 'Mostrar senha'}
                aria-pressed={showPassword}
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            <p id={`${ids.password}-dica`} className="text-text-secondary mt-1.5 text-sm">
              Pelo menos 8 caracteres.
            </p>
            {fieldError('password')}
          </div>
        </div>
      </fieldset>
      <div ref={turnstileRef} className="mt-4 empty:hidden" />

      {formError ? (
        <p
          id={ids.error}
          role="alert"
          className="bg-error-light text-error mt-5 rounded-lg p-3 text-sm"
        >
          {formError}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={!interactive || pending}
        className="bg-brand-600 hover:bg-brand-700 focus-visible:outline-brand-600 mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-xl px-6 text-base font-semibold text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-70"
      >
        {pending ? 'Criando sua conta…' : account ? 'Criar conta grátis →' : 'Continuar →'}
      </button>
      <p className="text-text-secondary mt-4 text-center text-sm">
        {account
          ? 'Confirme seu e-mail para iniciar o teste.'
          : 'Na próxima etapa, você cria seu acesso.'}
        <br />
        Já tem conta?{' '}
        <Link href="/login" className="text-brand-700 font-semibold underline underline-offset-4">
          Entrar
        </Link>
      </p>
    </form>
  );
}
