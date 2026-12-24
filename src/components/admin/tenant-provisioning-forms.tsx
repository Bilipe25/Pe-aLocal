'use client';

import { KeyRound, Plus, Store, UserPlus, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import {
  AdminFormField,
  toFieldErrors,
  type FieldErrors,
} from '@/components/admin/admin-form-field';
import { FormMessage } from '@/components/shared/form-message';
import { FormSubmitButton } from '@/components/shared/form-submit-button';
import { PreservingForm } from '@/components/shared/preserving-form';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  addTenantMemberAction,
  createStoreAction,
  createTenantAction,
} from '@/features/admin/actions';
import { slugify } from '@/lib/utils';
import { STORE_PLANS } from '@/domain/entitlements/plans';
import type { ActionResult } from '@/server/errors';

type FailedResult = Extract<ActionResult<unknown>, { success: false }>;

function useFormFeedback() {
  const [message, setMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  return {
    message,
    fieldErrors,
    clear() {
      setMessage(null);
      setFieldErrors({});
    },
    fail(result: FailedResult) {
      const errors = toFieldErrors(result.error.details);
      setFieldErrors(errors);
      setMessage(result.error.message);
      toast.error(result.error.message);
    },
  };
}

const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

function generatePassword(length = 14) {
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => PASSWORD_ALPHABET[value % PASSWORD_ALPHABET.length]).join('');
}

/** Campo de senha inicial com gerador; a senha fica visível para ser repassada à pessoa. */
function InitialPasswordField({
  id,
  name,
  required,
  errors,
  hint,
}: {
  id: string;
  name: string;
  required?: boolean;
  errors?: string[];
  hint: string;
}) {
  const [value, setValue] = useState('');
  const [visible, setVisible] = useState(false);

  return (
    <AdminFormField
      id={id}
      name={name}
      label="Senha inicial"
      type={visible ? 'text' : 'password'}
      autoComplete="new-password"
      spellCheck={false}
      minLength={required ? 8 : undefined}
      maxLength={128}
      required={required}
      value={value}
      onChange={(event) => setValue(event.target.value)}
      errors={errors}
      hint={hint}
      action={
        <Button
          type="button"
          variant="outline"
          className="h-11 shrink-0"
          onClick={() => {
            setValue(generatePassword());
            setVisible(true);
          }}
        >
          <KeyRound aria-hidden="true" /> Gerar
        </Button>
      }
    />
  );
}

/** Nome e endereço da loja; o endereço acompanha o nome até ser editado. */
function StoreIdentityFields({
  idPrefix,
  nameField,
  slugField,
  fieldErrors,
}: {
  idPrefix: string;
  nameField: string;
  slugField: string;
  fieldErrors: FieldErrors;
}) {
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);

  return (
    <>
      <AdminFormField
        id={`${idPrefix}-store-name`}
        name={nameField}
        label="Nome da loja"
        required
        maxLength={100}
        placeholder="Ex.: Burger do Zé — Centro"
        onChange={(event) => {
          if (!slugEdited) setSlug(slugify(event.target.value).slice(0, 60));
        }}
        errors={fieldErrors[nameField]}
      />
      <AdminFormField
        id={`${idPrefix}-store-slug`}
        name={slugField}
        label="Endereço do cardápio"
        required
        minLength={3}
        maxLength={60}
        pattern="[a-z0-9]+(-[a-z0-9]+)*"
        autoCapitalize="none"
        spellCheck={false}
        value={slug}
        onChange={(event) => {
          setSlugEdited(true);
          setSlug(event.target.value.toLowerCase());
        }}
        hint={
          <>
            O cardápio ficará em <span className="font-mono">/{slug || 'endereco-da-loja'}</span>.
            Use letras minúsculas, números e hífens.
          </>
        }
        errors={fieldErrors[slugField]}
      />
    </>
  );
}

/** Plano inicial da loja. Ajustes finos ficam em Personalização › Recursos. */
function StorePlanField({ name, idPrefix }: { name: string; idPrefix: string }) {
  return (
    <fieldset>
      <legend className="text-text-primary text-sm font-medium">Plano</legend>
      <p className="text-text-secondary mt-1 text-xs">
        Recursos que ainda não funcionam neste ambiente (ex.: Pix automático) ficam desligados até a
        integração ser ligada.
      </p>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {Object.values(STORE_PLANS).map((plan) => (
          <label
            key={plan.key}
            htmlFor={`${idPrefix}-${name}-${plan.key}`}
            className="border-border has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50 flex min-h-11 cursor-pointer gap-2 rounded-lg border p-3 text-sm"
          >
            <input
              id={`${idPrefix}-${name}-${plan.key}`}
              type="radio"
              name={name}
              value={plan.key}
              defaultChecked={plan.key === 'ESSENTIAL'}
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            <span>
              <span className="text-text-primary block font-semibold">{plan.label}</span>
              <span className="text-text-secondary mt-0.5 block text-xs">{plan.description}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const BILLING_OPTIONS = [
  {
    value: 'TRIAL',
    label: 'Teste grátis',
    description: 'Usa sem pagar pelo prazo das Configurações. Depois recebe a primeira fatura.',
  },
  {
    value: 'EXEMPT',
    label: 'Isenta',
    description: 'Não recebe fatura nem é pausada até você mudar em Cobranças.',
  },
] as const;

/** Como a loja nova começa na cobrança do PedidoLocal. */
function BillingSituationField({ idPrefix, errors }: { idPrefix: string; errors?: string[] }) {
  return (
    <fieldset>
      <legend className="text-text-primary text-sm font-medium">Mensalidade</legend>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {BILLING_OPTIONS.map((option, index) => (
          <label
            key={option.value}
            htmlFor={`${idPrefix}-billing-${option.value}`}
            className="border-border has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50 flex min-h-11 cursor-pointer gap-2 rounded-lg border p-3 text-sm"
          >
            <input
              id={`${idPrefix}-billing-${option.value}`}
              type="radio"
              name="billingSituation"
              value={option.value}
              defaultChecked={index === 0}
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            <span>
              <span className="text-text-primary block font-semibold">{option.label}</span>
              <span className="text-text-secondary mt-0.5 block text-xs">{option.description}</span>
            </span>
          </label>
        ))}
      </div>
      {errors ? <p className="text-error mt-2 text-sm font-medium">{errors.join(' ')}</p> : null}
    </fieldset>
  );
}

export function CreateTenantForm() {
  const router = useRouter();
  const feedback = useFormFeedback();
  const id = useId();

  async function handleSubmit(formData: FormData) {
    feedback.clear();
    const result = await createTenantAction(formData);
    if (!result.success) {
      feedback.fail(result);
      return;
    }
    toast.success(
      'Estabelecimento criado. Envie a senha inicial ao proprietário por um canal seguro.',
    );
    router.push(`/admin/tenants/${result.data.tenantId}`);
  }

  return (
    <PreservingForm action={handleSubmit} className="space-y-6">
      <FormMessage message={feedback.message} />

      <fieldset className="border-border bg-surface space-y-4 rounded-xl border p-5">
        <legend className="text-text-primary px-1 font-semibold">Estabelecimento</legend>
        <AdminFormField
          id={`${id}-tenant-name`}
          name="tenantName"
          label="Nome do estabelecimento"
          required
          maxLength={120}
          placeholder="Razão social ou nome fantasia"
          errors={feedback.fieldErrors.tenantName}
        />
        <AdminFormField
          id={`${id}-document`}
          name="document"
          label="CPF ou CNPJ (opcional)"
          inputMode="numeric"
          maxLength={18}
          errors={feedback.fieldErrors.document}
        />
      </fieldset>

      <fieldset className="border-border bg-surface space-y-4 rounded-xl border p-5">
        <legend className="text-text-primary px-1 font-semibold">Proprietário</legend>
        <AdminFormField
          id={`${id}-owner-name`}
          name="ownerName"
          label="Nome completo"
          required
          maxLength={100}
          autoComplete="off"
          errors={feedback.fieldErrors.ownerName}
        />
        <AdminFormField
          id={`${id}-owner-email`}
          name="ownerEmail"
          label="E-mail de acesso"
          type="email"
          required
          maxLength={254}
          autoComplete="off"
          errors={feedback.fieldErrors.ownerEmail}
        />
        <InitialPasswordField
          id={`${id}-owner-password`}
          name="ownerPassword"
          required
          errors={feedback.fieldErrors.ownerPassword}
          hint="Mínimo de 8 caracteres. Repasse por um canal seguro ou, depois, use “Nova senha” na lista da equipe para a pessoa receber por e-mail um link e definir a própria senha."
        />
      </fieldset>

      <fieldset className="border-border bg-surface space-y-4 rounded-xl border p-5">
        <legend className="text-text-primary px-1 font-semibold">Primeira loja</legend>
        <p className="text-text-secondary text-sm">
          A loja começa fechada. O proprietário configura horários, entrega e cardápio antes de
          abrir.
        </p>
        <StoreIdentityFields
          idPrefix={id}
          nameField="storeName"
          slugField="storeSlug"
          fieldErrors={feedback.fieldErrors}
        />
        <StorePlanField name="storePlan" idPrefix={id} />
        <BillingSituationField idPrefix={id} errors={feedback.fieldErrors.billingSituation} />
      </fieldset>

      <div className="flex justify-end">
        <FormSubmitButton pendingLabel="Criando…">Criar estabelecimento</FormSubmitButton>
      </div>
    </PreservingForm>
  );
}

function Disclosure({
  openLabel,
  icon,
  children,
}: {
  openLabel: string;
  icon: ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {icon} {openLabel}
      </Button>
    );
  }
  return <>{children(() => setOpen(false))}</>;
}

export function CreateStoreForm({ tenantId }: { tenantId: string }) {
  const router = useRouter();
  const feedback = useFormFeedback();
  const id = useId();

  return (
    <Disclosure openLabel="Adicionar loja" icon={<Plus aria-hidden="true" />}>
      {(close) => (
        <PreservingForm
          action={async (formData, form) => {
            feedback.clear();
            const result = await createStoreAction(tenantId, formData);
            if (!result.success) {
              feedback.fail(result);
              return;
            }
            toast.success('Loja criada. Ela começa fechada até a equipe configurá-la.');
            form.reset();
            close();
            router.refresh();
          }}
          className="border-border bg-surface-secondary space-y-4 rounded-lg border p-4"
          aria-label="Nova loja"
        >
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-text-primary flex items-center gap-2 text-sm font-semibold">
              <Store className="h-4 w-4" aria-hidden="true" /> Nova loja
            </h3>
            <Button type="button" variant="ghost" size="sm" onClick={close} aria-label="Cancelar">
              <X aria-hidden="true" />
            </Button>
          </div>
          <FormMessage message={feedback.message} />
          <StoreIdentityFields
            idPrefix={id}
            nameField="name"
            slugField="slug"
            fieldErrors={feedback.fieldErrors}
          />
          <StorePlanField name="plan" idPrefix={id} />
          <BillingSituationField idPrefix={id} errors={feedback.fieldErrors.billingSituation} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={close}>
              Cancelar
            </Button>
            <FormSubmitButton pendingLabel="Criando…">Criar loja</FormSubmitButton>
          </div>
        </PreservingForm>
      )}
    </Disclosure>
  );
}

const ROLE_OPTIONS = [
  { value: 'MANAGER', label: 'Gerente', description: 'Administra cardápio, pedidos e a loja.' },
  { value: 'ATTENDANT', label: 'Atendente', description: 'Opera pedidos e o balcão.' },
  { value: 'OWNER', label: 'Proprietário', description: 'Acesso total ao estabelecimento.' },
] as const;

export function AddTenantMemberForm({ tenantId }: { tenantId: string }) {
  const router = useRouter();
  const feedback = useFormFeedback();
  const id = useId();

  return (
    <Disclosure openLabel="Adicionar pessoa" icon={<UserPlus aria-hidden="true" />}>
      {(close) => (
        <PreservingForm
          action={async (formData, form) => {
            feedback.clear();
            const result = await addTenantMemberAction(tenantId, formData);
            if (!result.success) {
              feedback.fail(result);
              return;
            }
            toast.success(
              result.data.createdAccount
                ? 'Acesso criado. Envie a senha inicial à pessoa por um canal seguro.'
                : 'Acesso vinculado à conta que já existia com este e-mail.',
            );
            form.reset();
            close();
            router.refresh();
          }}
          className="border-border bg-surface-secondary space-y-4 rounded-lg border p-4"
          aria-label="Novo acesso da equipe"
        >
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-text-primary flex items-center gap-2 text-sm font-semibold">
              <UserPlus className="h-4 w-4" aria-hidden="true" /> Novo acesso
            </h3>
            <Button type="button" variant="ghost" size="sm" onClick={close} aria-label="Cancelar">
              <X aria-hidden="true" />
            </Button>
          </div>
          <FormMessage message={feedback.message} />
          <AdminFormField
            id={`${id}-member-name`}
            name="name"
            label="Nome"
            required
            maxLength={100}
            autoComplete="off"
            errors={feedback.fieldErrors.name}
          />
          <AdminFormField
            id={`${id}-member-email`}
            name="email"
            label="E-mail de acesso"
            type="email"
            required
            maxLength={254}
            autoComplete="off"
            errors={feedback.fieldErrors.email}
          />
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Papel</legend>
            {ROLE_OPTIONS.map((option, index) => (
              <Label
                key={option.value}
                className="border-border bg-surface flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal"
              >
                <input
                  type="radio"
                  name="role"
                  value={option.value}
                  defaultChecked={index === 0}
                  className="mt-1"
                />
                <span>
                  <span className="text-text-primary block text-sm font-medium">
                    {option.label}
                  </span>
                  <span className="text-text-secondary block text-xs">{option.description}</span>
                </span>
              </Label>
            ))}
            {feedback.fieldErrors.role && (
              <p className="text-error text-sm font-medium">
                {feedback.fieldErrors.role.join(' ')}
              </p>
            )}
          </fieldset>
          <InitialPasswordField
            id={`${id}-member-password`}
            name="password"
            errors={feedback.fieldErrors.password}
            hint="Necessária só quando o e-mail ainda não tem conta. Se já tiver, o acesso é vinculado e a senha atual continua valendo."
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={close}>
              Cancelar
            </Button>
            <FormSubmitButton pendingLabel="Salvando…">Dar acesso</FormSubmitButton>
          </div>
        </PreservingForm>
      )}
    </Disclosure>
  );
}
