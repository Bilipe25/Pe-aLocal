'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';

import type {
  AutomaticRecognitionBootstrap,
  CheckoutFormProps,
} from '@/components/storefront/checkout-form';
import {
  getLoadedCheckoutForm,
  loadCheckoutForm,
} from '@/components/storefront/checkout-form-preload';
import { StorefrontCheckoutFormLoading } from '@/components/storefront/storefront-tab-loading';

type CheckoutFormLoaderProps = Omit<
  CheckoutFormProps,
  'automaticRecognitionBootstrap' | 'automaticRecognitionManaged'
>;

const automaticRecognitionRequests = new Map<string, Promise<unknown>>();

function startAutomaticRecognition(storeSlug: string) {
  const recognitionEndpoint = `/api/storefront/${encodeURIComponent(storeSlug)}/checkout/recognition`;
  const pendingRequest = automaticRecognitionRequests.get(recognitionEndpoint);
  if (pendingRequest) return pendingRequest;

  const request = fetch(recognitionEndpoint, {
    method: 'GET',
    cache: 'no-store',
  })
    .then(async (response) => (response.ok ? ((await response.json()) as unknown) : null))
    .catch(() => null)
    .finally(() => {
      if (automaticRecognitionRequests.get(recognitionEndpoint) === request) {
        automaticRecognitionRequests.delete(recognitionEndpoint);
      }
    });
  automaticRecognitionRequests.set(recognitionEndpoint, request);
  return request;
}

const LazyCheckoutForm = dynamic<CheckoutFormProps>(loadCheckoutForm, {
  loading: () => <StorefrontCheckoutFormLoading />,
});

export function CheckoutFormLoader(props: CheckoutFormLoaderProps) {
  const [automaticRecognitionBootstrap, setAutomaticRecognitionBootstrap] =
    useState<AutomaticRecognitionBootstrap | null>(null);
  const [Form] = useState(() => getLoadedCheckoutForm() ?? LazyCheckoutForm);

  useEffect(() => {
    let active = true;
    const request = startAutomaticRecognition(props.storeSlug);
    queueMicrotask(() => {
      if (active) {
        setAutomaticRecognitionBootstrap({ storeSlug: props.storeSlug, request });
      }
    });
    void import('@/components/storefront/customer-recognition-dialog');
    return () => {
      active = false;
    };
  }, [props.storeSlug]);

  return (
    <Form
      {...props}
      automaticRecognitionManaged
      automaticRecognitionBootstrap={automaticRecognitionBootstrap}
    />
  );
}
