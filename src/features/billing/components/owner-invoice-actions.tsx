'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { FormMessage } from '@/components/shared/form-message';
import { FormSubmitButton } from '@/components/shared/form-submit-button';
import { PreservingForm } from '@/components/shared/preserving-form';
import { Button } from '@/components/ui/button';
import { reportInvoicePaymentAction } from '@/features/billing/owner-actions';
import { copyText } from '@/lib/copy-text';

export function CopyPixKeyButton({ pixKey }: { pixKey: string }) {
  return (
    <Button
      type="button"
      variant="outline"
      aria-label="Copiar chave Pix"
      onClick={async () => {
        try {
          await copyText(pixKey);
          toast.success('Chave Pix copiada.');
        } catch {
          toast.error('Não foi possível copiar. Selecione a chave e copie.');
        }
      }}
    >
      <Copy aria-hidden="true" /> Copiar
    </Button>
  );
}

export function ReportPaymentForm({ invoiceId }: { invoiceId: string }) {
  const [message, setMessage] = useState<string | null>(null);
  return (
    <PreservingForm
      aria-label="Avisar pagamento"
      className="space-y-3"
      action={async () => {
        setMessage(null);
        try {
          const result = await reportInvoicePaymentAction(invoiceId);
          if (result.success) toast.success('Aviso enviado. Vamos conferir o pagamento.');
          else setMessage(result.error.message);
        } catch {
          setMessage('Sem conexão. Seu aviso não foi enviado. Tente de novo.');
        }
      }}
    >
      <FormMessage message={message} />
      <FormSubmitButton size="lg" className="w-full" pendingLabel="Avisando…">
        <Check aria-hidden="true" /> Já paguei
      </FormSubmitButton>
      <p className="text-text-secondary text-center text-sm">
        A confirmação é feita por uma pessoa e pode levar até 1 dia útil.
      </p>
    </PreservingForm>
  );
}
