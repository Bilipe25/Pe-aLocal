import {
  boolean,
  enum as enumSchema,
  maxLength,
  object,
  string,
  superRefine,
  trim,
  type infer as Infer,
} from 'zod/v4-mini';

import { validateBrazilianPhone } from '@/lib/brazil';
import {
  MERCADO_PAGO_SANDBOX_PIX_EMAIL_MESSAGE,
  MERCADO_PAGO_SANDBOX_PIX_PAYER_EMAIL,
} from '@/lib/mercado-pago/sandbox';
import { parseChangeForCents } from '@/lib/storefront/checkout-change';

export const checkoutFormSchema = object({
  identityMode: enumSchema(['VISITOR', 'RECOGNIZED', 'AUTHENTICATED']),
  customerName: string().check(trim(), maxLength(100)),
  customerPhone: string().check(trim(), maxLength(20)),
  modality: enumSchema(['DELIVERY', 'PICKUP']),
  /** Fixo por loja: decide se a região é exigida (ZONES) ou não (FIXED/DISTANCE). */
  deliveryFeeMode: enumSchema(['ZONES', 'FIXED', 'DISTANCE']),
  deliveryZoneId: string().check(maxLength(100)),
  deliveryPostalCode: string().check(maxLength(9)),
  savedAddressReference: string().check(maxLength(128)),
  address: object({
    street: string().check(trim(), maxLength(160)),
    number: string().check(trim(), maxLength(30)),
    neighborhood: string().check(trim(), maxLength(80, 'Use no máximo 80 caracteres.')),
    complement: string().check(trim(), maxLength(120, 'Use no máximo 120 caracteres.')),
    reference: string().check(trim(), maxLength(200, 'Use no máximo 200 caracteres.')),
  }),
  saveCustomerData: boolean(),
  addressLabel: enumSchema(['HOME', 'WORK', 'OTHER']),
  setAddressAsDefault: boolean(),
  paymentMethod: enumSchema(['PIX', 'CASH', 'CARD_ON_DELIVERY']),
  onlinePayment: boolean(),
  onlineSandbox: boolean(),
  payerEmail: string().check(trim(), maxLength(254)),
  cashWithoutChange: boolean(),
  changeFor: string().check(maxLength(20)),
  couponCode: string().check(trim(), maxLength(32)),
  notes: string().check(trim(), maxLength(500, 'Use no máximo 500 caracteres.')),
}).check(
  superRefine((data, ctx) => {
    if (data.identityMode === 'VISITOR') {
      if (data.customerName.length < 2) {
        ctx.addIssue({
          code: 'custom',
          path: ['customerName'],
          message: 'Informe seu nome.',
          input: data.customerName,
        });
      }
      if (!validateBrazilianPhone(data.customerPhone)) {
        ctx.addIssue({
          code: 'custom',
          path: ['customerPhone'],
          message: 'Informe um telefone brasileiro válido.',
          input: data.customerPhone,
        });
      }
    }
    if (data.modality === 'DELIVERY') {
      // Sem CEP, o cliente poderia escolher a região de taxa mais barata: o CEP
      // confirma que o endereço pertence à região escolhida.
      if (
        (data.deliveryPostalCode || !data.savedAddressReference) &&
        !/^\d{5}-?\d{3}$/.test(data.deliveryPostalCode ?? '')
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['deliveryPostalCode'],
          message: data.deliveryPostalCode
            ? 'Use os 8 números do CEP.'
            : 'Informe o CEP do endereço de entrega.',
          input: data.deliveryPostalCode,
        });
      }
      if (data.deliveryFeeMode === 'ZONES' && !data.deliveryZoneId && !data.savedAddressReference) {
        ctx.addIssue({
          code: 'custom',
          path: ['deliveryZoneId'],
          message: 'Escolha uma região atendida.',
          input: data.deliveryZoneId,
        });
      }
      if (!data.savedAddressReference) {
        const requiredAddressFields = [
          ['street', 'Informe a rua.'],
          ['number', 'Informe o número.'],
          // Sem região, o bairro não vem do nome dela: o cliente informa.
          ...(data.deliveryFeeMode === 'ZONES'
            ? []
            : ([['neighborhood', 'Informe o bairro.']] as const)),
        ] as const;
        for (const [field, message] of requiredAddressFields) {
          if (data.address[field].trim().length < 2 && field !== 'number') {
            ctx.addIssue({
              code: 'custom',
              path: ['address', field],
              message,
              input: data.address[field],
            });
          } else if (field === 'number' && !data.address.number.trim()) {
            ctx.addIssue({
              code: 'custom',
              path: ['address', field],
              message,
              input: data.address.number,
            });
          }
        }
      }
    }
    if (!data.saveCustomerData && data.setAddressAsDefault) {
      ctx.addIssue({
        code: 'custom',
        path: ['setAddressAsDefault'],
        message: 'Ative o salvamento dos dados para definir um endereço principal.',
        input: data.setAddressAsDefault,
      });
    }
    if (
      data.paymentMethod === 'CASH' &&
      !data.cashWithoutChange &&
      (parseChangeForCents(data.changeFor) ?? 0) <= 0
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['changeFor'],
        message: 'Informe o valor em dinheiro ou escolha “Sem troco”.',
        input: data.changeFor,
      });
    }
    const onlinePixSelected = data.onlinePayment && data.paymentMethod === 'PIX';
    if (onlinePixSelected && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(data.payerEmail.trim())) {
      ctx.addIssue({
        code: 'custom',
        path: ['payerEmail'],
        message: 'Informe um e-mail válido para gerar o Pix.',
        input: data.payerEmail,
      });
    }
    if (
      onlinePixSelected &&
      data.onlineSandbox &&
      data.payerEmail.trim().toLowerCase() !== MERCADO_PAGO_SANDBOX_PIX_PAYER_EMAIL
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['payerEmail'],
        message: MERCADO_PAGO_SANDBOX_PIX_EMAIL_MESSAGE,
        input: data.payerEmail,
      });
    }
  }),
);

export type CheckoutFormValues = Infer<typeof checkoutFormSchema>;

export function formatPostalCode(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
}

/** O que ainda falta para enviar, com as mesmas regras da validação e na ordem da tela. */
export function missingCheckoutFields(values: CheckoutFormValues): string[] {
  const result = checkoutFormSchema.safeParse(values);
  if (result.success) return [];
  const paths = new Set(result.error.issues.map((issue) => issue.path.join('.')));
  const streetMissing = paths.has('address.street') || paths.has('address.number');
  const postalCodeMissing = paths.has('deliveryPostalCode');
  return [
    paths.has('customerName') && 'nome',
    paths.has('customerPhone') && 'WhatsApp',
    paths.has('deliveryZoneId') && 'bairro',
    streetMissing && 'endereço',
    !streetMissing && postalCodeMissing && 'CEP',
    !streetMissing && paths.has('address.neighborhood') && 'bairro',
    paths.has('payerEmail') && 'e-mail do Pix',
    paths.has('changeFor') && 'troco',
  ].filter((label): label is string => Boolean(label));
}

/** "Falta nome." ou "Faltam nome, WhatsApp e endereço." */
export function missingFieldsMessage(missing: string[]) {
  if (missing.length === 0) return null;
  if (missing.length === 1) return `Falta ${missing[0]}.`;
  return `Faltam ${missing.slice(0, -1).join(', ')} e ${missing.at(-1)}.`;
}
