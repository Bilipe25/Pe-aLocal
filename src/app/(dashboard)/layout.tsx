import '@/app/panel.css';
import { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
import { merchantMetadata } from '@/lib/brand/merchant-metadata';
import { PANEL_APPS, panelAppMetadata } from '@/lib/pwa/manifest';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { requireAuthenticatedUser } from '@/server/auth';
import {
  hasTenantPermission,
  Permission,
  PlatformRole,
  singleScreenHome,
  tenantAccessScope,
} from '@/server/permissions';
import { QueryProvider } from '@/providers/query-provider';
import { DashboardShell } from '@/components/dashboard/dashboard-shell';
import { SingleScreenShell } from '@/components/dashboard/single-screen-shell';
import { DashboardOperationsProvider } from '@/components/dashboard/dashboard-operations-context';
import { OwnerBillingNotice } from '@/features/billing/components/owner-billing-notice';
import { AnnouncementBanner } from '@/features/notifications/components/announcement-banner';
import { NotificationsProvider } from '@/features/notifications/components/notifications-provider';
import { AccessWatcher } from '@/features/team/components/access-watcher';
import { AutoPrintAgent } from '@/features/printing/auto-print-agent';
import { SetupStepBar } from '@/features/stores/components/setup-step-bar';
import { panelAvailabilityReason } from '@/features/stores/panel-hours';
import { getStorefrontUrl } from '@/lib/storefront/urls';
import { getStoreAvailabilityStateForTenant } from '@/server/services/store-availability.service';
import { hasOpenDiningSessions } from '@/server/repositories/dining-table-session.repository';
import {
  getActiveStoreContext,
  listAccessibleStores,
} from '@/server/services/store-context.service';
import { areStoreNotificationsEnabled } from '@/server/services/store-notification.service';
import { isDayClosingEnabled } from '@/server/services/store-day.service';
import { canUseStoreStaffPush } from '@/server/services/store-staff-push-subscription.service';
import type { LockableNavKey } from '@/components/dashboard/panel-nav';
import { AiScopeProvider } from '@/features/ai/scope';
import { getAiProvider } from '@/server/ai';
import { isAiAvailable } from '@/server/services/ai-assistant.service';
import { minimumPlanForFeature } from '@/domain/entitlements/plan-upgrade';
import {
  isCustomerListIncluded,
  isStoreFeatureAvailable,
  type StoreFeatureKey,
} from '@/domain/entitlements/store-features';

export const metadata: Metadata = {
  ...merchantMetadata('Painel'),
  ...panelAppMetadata('painel'),
};

export const viewport: Viewport = {
  themeColor: PANEL_APPS.painel.themeColor,
};

const LOCKABLE_NAV_FEATURES: Record<LockableNavKey, StoreFeatureKey> = {
  pos: 'pos',
  kds: 'kds',
  diningRoom: 'dineInQr',
  customers: 'advancedReports',
  loyalty: 'loyalty',
  offers: 'combosPromotions',
  reports: 'advancedReports',
};

/** Recursos fora do plano, com o plano que os libera, para o menu mostrar com cadeado. */
function lockedNavFor(
  entitlement: Partial<Record<string, unknown>> | null | undefined,
): Partial<Record<LockableNavKey, string>> {
  const locked: Partial<Record<LockableNavKey, string>> = {};
  for (const [navKey, feature] of Object.entries(LOCKABLE_NAV_FEATURES) as [
    LockableNavKey,
    StoreFeatureKey,
  ][]) {
    if (isStoreFeatureAvailable(entitlement ?? {}, feature)) continue;
    const plan = minimumPlanForFeature(feature);
    if (plan) locked[navKey] = plan.label;
  }
  return locked;
}

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  await connection();
  let session;
  try {
    session = await requireAuthenticatedUser();
  } catch {
    redirect('/login?redirect=/dashboard');
  }

  if (session.platformRole === PlatformRole.SUPER_ADMIN) {
    redirect('/admin');
  }

  if (!session.tenantId || !session.tenantRole) {
    redirect('/access-pending');
  }

  const access = {
    tenantRole: session.tenantRole,
    permissionOverrides: session.permissionOverrides,
  };
  if (singleScreenHome(session.tenantRole)) {
    return (
      <DashboardOperationsProvider>
        <AccessWatcher
          tenantId={session.tenantId}
          userId={session.userId}
          scope={tenantAccessScope(session.userId, access)}
        />
        <SingleScreenShell userName={session.name}>
          <QueryProvider>{children}</QueryProvider>
        </SingleScreenShell>
      </DashboardOperationsProvider>
    );
  }

  const [storesPage, activeContext] = await Promise.all([
    listAccessibleStores({ pageSize: 100 }),
    getActiveStoreContext(),
  ]);
  const provider = getAiProvider();
  const activeStore = activeContext?.store
    ? {
        id: activeContext.store.id,
        name: activeContext.store.name,
        slug: activeContext.store.slug,
        status: activeContext.store.status,
        isActive: activeContext.store.isActive,
      }
    : null;
  // Status efetivo (horário, pausa, prontidão) para o atalho do cabeçalho no celular.
  const availability = activeContext
    ? await getStoreAvailabilityStateForTenant(session.tenantId, activeContext.store.id)
        .then(({ availability, snapshot }) => ({
          ...availability,
          schedulingEnabled: snapshot.settings?.schedulingEnabled ?? false,
        }))
        .catch(() => null)
    : null;
  // Sem QR no salão, o Salão some do menu, a não ser que ainda haja mesa
  // aberta para encerrar (ex.: recurso desligado no meio do expediente).
  const diningRoomIncluded =
    activeContext?.store.entitlement?.dineInQrEnabled === true ||
    (activeContext
      ? await hasOpenDiningSessions(session.tenantId, activeContext.store.id).catch(() => false)
      : false);

  const canCloseDay =
    activeContext && hasTenantPermission(access, Permission.CLOSE_STORE_DAY)
      ? await isDayClosingEnabled({
          tenantId: session.tenantId,
          storeId: activeContext.store.id,
        }).catch(() => false)
      : false;

  const shell = (
    <DashboardShell
      userName={session.name}
      tenantRole={session.tenantRole}
      stores={storesPage.items}
      activeStore={activeStore}
      activeStoreUrl={activeStore ? getStorefrontUrl(activeStore.slug) : null}
      storeStatus={
        activeContext && availability
          ? {
              storeId: activeContext.store.id,
              status: activeContext.store.status,
              configurationVersion: activeContext.store.configurationVersion,
              state: availability.state,
              schedulingEnabled: availability.schedulingEnabled,
              reason: panelAvailabilityReason(availability, activeContext.store.timeZone),
              canChange: hasTenantPermission(access, Permission.CHANGE_STORE_STATUS),
              canEditHours: hasTenantPermission(access, Permission.EDIT_STORE_HOURS),
            }
          : null
      }
      lockedNav={
        activeContext && session.tenantRole === 'OWNER'
          ? lockedNavFor(activeContext.store.entitlement)
          : undefined
      }
      canViewOrders={hasTenantPermission(access, Permission.VIEW_ORDERS)}
      canViewCatalog={hasTenantPermission(access, Permission.VIEW_CATALOG)}
      hasDeviceAlerts={Boolean(activeStore && canUseStoreStaffPush(access))}
      canViewCoupons={hasTenantPermission(access, Permission.VIEW_COUPONS)}
      canOperatePos={Boolean(
        activeContext?.store.entitlement?.posEnabled &&
        hasTenantPermission(access, Permission.OPERATE_POS),
      )}
      canViewOffers={Boolean(
        activeContext?.store.entitlement?.combosPromotionsEnabled &&
        hasTenantPermission(access, Permission.VIEW_OFFERS),
      )}
      canViewKds={Boolean(
        activeContext?.store.entitlement?.kdsEnabled &&
        hasTenantPermission(access, Permission.OPERATE_KITCHEN),
      )}
      canViewDiningRoom={
        diningRoomIncluded && hasTenantPermission(access, Permission.VIEW_DINING_ROOM)
      }
      canViewReports={Boolean(
        activeContext?.store.entitlement?.advancedReportsEnabled &&
        hasTenantPermission(access, Permission.VIEW_REPORTS),
      )}
      canCloseDay={canCloseDay}
      canUseAssistant={Boolean(
        activeStore &&
        hasTenantPermission(access, Permission.VIEW_BASIC_REPORTS) &&
        isAiAvailable(),
      )}
      canViewCustomers={Boolean(
        activeContext &&
        isCustomerListIncluded(activeContext.store.entitlement ?? {}) &&
        hasTenantPermission(access, Permission.VIEW_CUSTOMERS),
      )}
      canViewLoyalty={Boolean(
        activeContext?.store.entitlement?.loyaltyEnabled &&
        hasTenantPermission(access, Permission.VIEW_LOYALTY),
      )}
      merchantPush={
        activeStore &&
        String(process.env.MERCHANT_WEB_PUSH_ENABLED) === 'true' &&
        process.env.WEB_PUSH_VAPID_PUBLIC_KEY &&
        hasTenantPermission(access, Permission.VIEW_ORDERS) &&
        hasTenantPermission(access, Permission.VIEW_ORDER_DETAILS)
          ? {
              publicVapidKey: process.env.WEB_PUSH_VAPID_PUBLIC_KEY,
              storeId: activeStore.id,
              storeName: activeStore.name,
            }
          : undefined
      }
    >
      <>
        <AnnouncementBanner />
        {activeStore && session.tenantRole === 'OWNER' ? (
          <Suspense fallback={null}>
            <OwnerBillingNotice storeId={activeStore.id} />
          </Suspense>
        ) : null}
        {activeStore &&
        isStoreFeatureAvailable(activeContext?.store.entitlement ?? {}, 'orderPrinting') &&
        hasTenantPermission(access, Permission.VIEW_ORDER_DETAILS) ? (
          <AutoPrintAgent key={activeStore.id} storeId={activeStore.id} />
        ) : null}
        <Suspense fallback={null}>
          <SetupStepBar storeId={activeStore?.id ?? null} />
        </Suspense>
        {children}
      </>
    </DashboardShell>
  );

  return (
    <DashboardOperationsProvider>
      <AccessWatcher
        tenantId={session.tenantId}
        userId={session.userId}
        scope={tenantAccessScope(session.userId, access)}
      />
      <AiScopeProvider
        key={[
          tenantAccessScope(session.userId, access),
          activeStore?.id,
          activeContext?.store.entitlement?.advancedReportsEnabled,
        ].join(':')}
        value={{
          storeId: activeStore?.id ?? '',
          enabled: isAiAvailable(),
          voice: Boolean(provider?.transcribe),
          pdf: provider?.name === 'workers-ai',
          photo: Boolean(provider && !provider.model.includes('gpt-oss')),
          advanced: Boolean(
            activeContext?.store.entitlement?.advancedReportsEnabled &&
            hasTenantPermission(access, Permission.VIEW_REPORTS),
          ),
        }}
      >
        <QueryProvider>
          {activeContext && areStoreNotificationsEnabled() ? (
            <NotificationsProvider
              key={activeContext.store.id}
              storeId={activeContext.store.id}
              timeZone={activeContext.store.timeZone}
              authorizationScope={tenantAccessScope(session.userId, access)}
            >
              {shell}
            </NotificationsProvider>
          ) : (
            shell
          )}
        </QueryProvider>
      </AiScopeProvider>
    </DashboardOperationsProvider>
  );
}
