'use server';

import { runStoreBillingChange } from '@/features/billing/after-billing-change';
import { reportInvoicePayment } from '@/server/services/store-invoice.service';

/** "Já paguei": o serviço confere o dono e o estabelecimento. Nunca confirma o pagamento. */
export async function reportInvoicePaymentAction(invoiceId: string) {
  return runStoreBillingChange(() => reportInvoicePayment(invoiceId));
}
