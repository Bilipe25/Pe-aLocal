'use client';

import { Eye, EyeOff, MailCheck } from 'lucide-react';
import Link from 'next/link';
import { useId, useRef, useState } from 'react';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MARKETING_PLANS, TRIAL_LABEL, formatBRL, type MarketingPlan } from '@/content/marketing';
import { trackMarketingEvent } from '@/lib/marketing/analytics';
import { getTurnstileToken } from '@/lib/turnstile-client';
import { planKeyFromMarketingSlug, selfSignupSchema } from '@/schemas/self-signup';

type FieldName = 'name' | 'email' | 'password' | 'storeName' | 'phone' | 'plan';
type FieldErrors = Partial<Record<FieldName, string>>;

const selectClass =
  'border-border bg-surface text-text-primary focus-visible:ring-brand-500 flex h-11 w-full rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none';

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

const TURNSTILE_TIMEOUT_MS = 30_000;

function withTimeout<T>(promise: Promise<T>, ms: number) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('A verificação anti-robô demorou demais. Tente de novo.')),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function SignupForm({ defaultPlan }: { defaultPlan: MarketingPlan['slug'] }) {
  const ids = {
    name: useId(),
    email: useId(),
    password: useId(),
    storeName: useId(),
    phone: useId(),
    plan: useId(),
    error: useId(),
  };
  const turnstileRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const [plan, setPlan] = useState<MarketingPlan['slug']>(defaultPlan);
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [sentTo, setSentTo] = useState<string | null>(null);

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
    };
    setFormError(null);
    // Erros de preenchimento aparecem na hora, sem esperar a verificação anti-robô.
    const local = selfSignupSchema.safeParse(values);
    if (!local.success) {
      const fields: FieldErrors = {};
      for (const issue of local.error.issues) {
        const field = issue.path[0] as FieldName | undefined;
        if (field) fields[field] ??= issue.message;
      }
      setFieldErrors(fields);
      setFormError('Revise os campos destacados.');
      return;
    }
    setFieldErrors({});
    setPending(true);
    try {
      const turnstileToken = await withTimeout(
        getTurnstileToken(turnstileRef.current, 'self-signup'),
        TURNSTILE_TIMEOUT_MS,
      );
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
        setFormError(message);
        return;
      }
      trackMarketingEvent('signup_submitted', { plan });
      setSentTo(body?.email ?? String(form.get('email') ?? ''));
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
        <h2 className="font-display mt-5 text-2xl font-bold">Confirme seu e-mail</h2>
        <p className="text-text-secondary mt-3 leading-7">
          Enviamos um link para <strong className="text-text-primary">{sentTo}</strong>. Abra o
          e-mail e toque em confirmar: sua loja é criada na hora, com {TRIAL_LABEL.toLowerCase()}.
        </p>
        <p className="text-text-secondary mt-4 text-sm">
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
      <h1 className="font-display text-4xl font-bold">Crie sua loja</h1>
      <p className="text-text-secondary mt-2 text-sm">30 dias grátis, sem cartão.</p>

      <div className="mt-4 rounded-xl bg-[#f4e6d1] p-3">
        <Label htmlFor={ids.plan}>Plano e preço após o teste</Label>
        <select
          id={ids.plan}
          name="plan"
          value={plan}
          disabled={pending}
          onChange={(event) => setPlan(event.target.value as MarketingPlan['slug'])}
          className={`${selectClass} mt-1.5`}
        >
          {MARKETING_PLANS.map((item) => (
            <option key={item.slug} value={item.slug}>
              {item.name}: {formatBRL(item.monthlyPrice)}/mês
            </option>
          ))}
        </select>
        <p className="text-text-secondary mt-1.5 text-sm">
          Teste o plano escolhido. Só pague se continuar.
        </p>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Label htmlFor={ids.storeName}>Nome da loja</Label>
          <Input
            id={ids.storeName}
            name="storeName"
            required
            maxLength={100}
            autoComplete="organization"
            placeholder="Ex.: Burger do Zé"
            className="mt-1.5 h-11"
            aria-invalid={Boolean(fieldErrors.storeName)}
            aria-describedby={describe('storeName')}
          />
          {fieldError('storeName')}
        </div>
        <div>
          <Label htmlFor={ids.name}>Seu nome</Label>
          <Input
            id={ids.name}
            name="name"
            required
            maxLength={100}
            autoComplete="name"
            className="mt-1.5 h-11"
            aria-invalid={Boolean(fieldErrors.name)}
            aria-describedby={describe('name')}
          />
          {fieldError('name')}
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
            className="mt-1.5 h-11"
            aria-invalid={Boolean(fieldErrors.phone)}
            aria-describedby={describe('phone')}
          />
          {fieldError('phone')}
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor={ids.email}>E-mail</Label>
          <Input
            id={ids.email}
            name="email"
            type="email"
            required
            maxLength={254}
            autoComplete="email"
            inputMode="email"
            className="mt-1.5 h-11"
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={describe('email')}
          />
          {fieldError('email')}
        </div>
        <div className="sm:col-span-2">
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
              className="h-11 pr-12"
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
          <p id={`${ids.password}-dica`} className="text-text-secondary mt-1.5 text-xs">
            Pelo menos 8 caracteres.
          </p>
          {fieldError('password')}
        </div>
      </div>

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
        disabled={pending}
        className="bg-brand-600 hover:bg-brand-700 focus-visible:outline-brand-600 mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-xl px-6 text-base font-semibold text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-70"
      >
        {pending ? 'Criando sua conta…' : 'Criar conta grátis →'}
      </button>
      <p className="text-text-secondary mt-4 text-center text-sm">
        Confirme seu e-mail para iniciar o teste.
        <br />
        Já tem conta?{' '}
        <Link href="/login" className="text-brand-700 font-semibold underline underline-offset-4">
          Entrar
        </Link>
      </p>
    </form>
  );
}
