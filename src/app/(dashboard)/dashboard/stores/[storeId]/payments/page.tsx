import Link from 'next/link';

import { PageHeader } from '@/components/shared/page-header';
import { PaymentSettingsForm } from '@/features/stores/components/payment-settings-form';
import { OnlinePaymentSettings } from '@/features/stores/components/online-payment-settings';
import { PaymentProviderAlerts } from '@/features/stores/components/payment-provider-alerts';
import { loadStorePageData } from '@/features/stores/page-access';
import { resolveStorePaymentAlertAction } from '@/features/stores/payment-provider-actions';
import { parseMercadoPagoConnectionFeedback } from '@/lib/mercado-pago/oauth-feedback';
import { getStorePaymentSettings } from '@/server/services/store-settings.service';
import {
  getMercadoPagoCapability,
  getOnlinePaymentUnavailableReason,
} from '@/server/services/mercado-pago-connection.service';
import {
  getStoreOnlinePaymentReceipts,
  listStorePaymentAlerts,
} from '@/server/services/payment-provider-alert-query.service';
import { OnlinePaymentReceipts } from '@/features/stores/components/online-payment-receipts';

export const metadata = { title: 'Pagamentos' };

export default async function StorePaymentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<{ connection?: string }>;
}) {
  const [{ storeId }, query] = await Promise.all([params, searchParams]);
  const [{ store, canEdit }, onlineCapability, paymentAlerts, receipts] = await Promise.all([
    loadStorePageData(() => getStorePaymentSettings(storeId)),
    getMercadoPagoCapability(storeId),
    // Alertas antigos continuam valendo mesmo com o Pix automático desligado.
    listStorePaymentAlerts(storeId).catch(() => null),
    getStoreOnlinePaymentReceipts(storeId).catch(() => null),
  ]);
  const onlineUnavailableReason = onlineCapability
    ? null
    : await getOnlinePaymentUnavailableReason(storeId);
  const requestedFeedback = parseMercadoPagoConnectionFeedback(query.connection);
  const connectionFeedback =
    requestedFeedback === 'connected' && onlineCapability?.connection?.status !== 'ACTIVE'
      ? 'error'
      : requestedFeedback;

  return (
    <div>
      <PageHeader
        title="Pagamentos"
        description="Defina as formas aceitas e mantenha os dados Pix desta unidade protegidos."
        backHref={`/dashboard/stores/${storeId}`}
      />
      <section className="max-w-4xl space-y-5" aria-label="Configurações de pagamento">
        {paymentAlerts ? (
          <PaymentProviderAlerts
            alerts={paymentAlerts.alerts}
            timeZone={paymentAlerts.timeZone}
            linkOrders
            onResolve={canEdit ? resolveStorePaymentAlertAction.bind(null, storeId) : undefined}
          />
        ) : null}
        <PaymentSettingsForm
          key={`manual-${store.configurationVersion}`}
          storeId={storeId}
          expectedConfigurationVersion={store.configurationVersion}
          settings={store.settings}
          readOnly={!canEdit}
        />
        {onlineCapability ? (
          <OnlinePaymentSettings
            key={store.configurationVersion}
            storeId={storeId}
            expectedConfigurationVersion={store.configurationVersion}
            capability={onlineCapability}
            connectionFeedback={connectionFeedback}
            readOnly={!canEdit}
          />
        ) : onlineUnavailableReason ? (
          <p
            className="border-border bg-surface text-text-secondary mb-4 rounded-xl border p-4 text-sm"
            role="note"
          >
            <span className="text-text-primary font-semibold">Pix automático: </span>
            {onlineUnavailableReason === 'not_in_plan' ? (
              <>
                não faz parte do plano desta loja. Os pedidos usam o Pix manual configurado acima.{' '}
                <Link href="/dashboard/plan" className="text-brand-700 font-medium underline">
                  Ver o plano da loja
                </Link>
              </>
            ) : (
              'faz parte do seu plano e será liberado assim que a integração com o Mercado Pago estiver pronta na plataforma. Até lá, os pedidos usam o Pix manual configurado acima.'
            )}
          </p>
        ) : null}
        {receipts && (onlineCapability || receipts.paidCount > 0) ? (
          <details className="border-border bg-surface rounded-xl border px-4">
            <summary className="cursor-pointer py-4 font-semibold">
              Recebimentos dos últimos 30 dias
            </summary>
            <OnlinePaymentReceipts receipts={receipts} />
          </details>
        ) : null}
      </section>
    </div>
  );
}
