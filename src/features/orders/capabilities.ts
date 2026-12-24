import { hasTenantPermission, Permission, type TenantAccess } from '@/server/permissions';

export interface OrderCapabilities {
  canAcceptOrder: boolean;
  canStartPreparation: boolean;
  canMarkReady: boolean;
  canDispatch: boolean;
  canComplete: boolean;
  canCancel: boolean;
  canConfirmPayment: boolean;
  canReviewPayment: boolean;
  canRefundPayment: boolean;
  canViewCustomerContact: boolean;
  canViewPaymentDetails: boolean;
  canViewHistory: boolean;
  canAddInternalNote: boolean;
}

export function getOrderCapabilities(access: TenantAccess): OrderCapabilities {
  const canUpdateStatus = hasTenantPermission(access, Permission.UPDATE_ORDER_STATUS);

  return {
    canAcceptOrder: hasTenantPermission(access, Permission.ACCEPT_ORDERS),
    canStartPreparation: canUpdateStatus,
    canMarkReady: canUpdateStatus,
    canDispatch: canUpdateStatus,
    canComplete: hasTenantPermission(access, Permission.COMPLETE_ORDERS),
    canCancel: hasTenantPermission(access, Permission.CANCEL_ORDERS),
    canConfirmPayment: hasTenantPermission(access, Permission.CONFIRM_MANUAL_PAYMENT),
    canReviewPayment: hasTenantPermission(access, Permission.CONFIRM_MANUAL_PAYMENT),
    canRefundPayment: hasTenantPermission(access, Permission.REFUND_PAYMENT),
    canViewCustomerContact: hasTenantPermission(access, Permission.VIEW_CUSTOMER_CONTACT),
    canViewPaymentDetails: hasTenantPermission(access, Permission.VIEW_ORDER_PAYMENT_DETAILS),
    canViewHistory: hasTenantPermission(access, Permission.VIEW_ORDER_HISTORY),
    canAddInternalNote: hasTenantPermission(access, Permission.ADD_INTERNAL_ORDER_NOTE),
  };
}
