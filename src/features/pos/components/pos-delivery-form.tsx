'use client';

import { Loader2 } from 'lucide-react';
import type { Dispatch, ReactNode, SetStateAction } from 'react';

import { CustomerStaffNotes } from '@/components/shared/customer-staff-notes';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatCurrency } from '@/lib/utils';

import type { PosAddress, PosCustomerLookup, Workspace } from '../pos-types';

export type PosLookupState = 'idle' | 'loading' | 'not-found' | 'error';

/** Cliente, endereço e região da entrega. */
export function PosDeliveryForm({
  canLookupCustomer,
  customerSearch,
  setCustomerSearch,
  customerResults,
  setCustomerResults,
  lookupState,
  setLookupState,
  lookupError,
  lookupCustomer,
  selectCustomer,
  customerLookup,
  setCustomerLookup,
  setCustomerId,
  busy,
  openOrder,
  selectSavedAddress,
  customerName,
  setCustomerName,
  customerPhone,
  changeCustomerPhone,
  phoneIncomplete,
  deliveryFeeMode,
  deliveryZones,
  address,
  setAddress,
  postalCodeIncomplete,
  saveCustomerData,
  setSaveCustomerData,
  loyaltyCard,
}: {
  canLookupCustomer: boolean;
  customerSearch: string;
  setCustomerSearch: (value: string) => void;
  customerResults: PosCustomerLookup[];
  setCustomerResults: (value: PosCustomerLookup[]) => void;
  lookupState: PosLookupState;
  setLookupState: (value: PosLookupState) => void;
  lookupError: string | null;
  lookupCustomer: () => Promise<void>;
  selectCustomer: (customer: PosCustomerLookup) => void;
  customerLookup: PosCustomerLookup | null;
  setCustomerLookup: (value: PosCustomerLookup | null) => void;
  setCustomerId: (value: string | undefined) => void;
  busy: boolean;
  openOrder: (next: { kind: 'order'; orderId: string; keepCustomer: boolean }) => void;
  selectSavedAddress: (saved: PosCustomerLookup['addresses'][number]) => void;
  customerName: string;
  setCustomerName: (value: string) => void;
  customerPhone: string;
  changeCustomerPhone: (value: string) => void;
  phoneIncomplete: boolean;
  deliveryFeeMode: string;
  deliveryZones: Workspace['deliveryZones'];
  address: PosAddress;
  setAddress: Dispatch<SetStateAction<PosAddress>>;
  postalCodeIncomplete: boolean;
  saveCustomerData: boolean;
  setSaveCustomerData: (value: boolean) => void;
  loyaltyCard: ReactNode;
}) {
  return (
    <section
      className="border-border bg-surface rounded-2xl border p-4"
      aria-labelledby="delivery-customer-heading"
    >
      <h2 id="delivery-customer-heading" className="font-bold">
        Cliente e entrega
      </h2>
      {canLookupCustomer ? (
        <div className="mt-3 grid grid-cols-[1fr_auto] gap-3">
          <label className="text-sm font-semibold">
            Buscar cliente
            <Input
              className="mt-1"
              type="search"
              value={customerSearch}
              onChange={(event) => {
                setCustomerSearch(event.target.value);
                setCustomerResults([]);
                if (lookupState !== 'loading') setLookupState('idle');
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void lookupCustomer();
                }
              }}
              placeholder="Nome ou telefone"
            />
          </label>
          <Button
            className="self-end"
            variant="outline"
            disabled={lookupState === 'loading' || customerSearch.trim().length < 2}
            onClick={() => void lookupCustomer()}
          >
            {lookupState === 'loading' ? <Loader2 className="animate-spin" /> : null}
            Buscar
          </Button>
        </div>
      ) : null}
      <div aria-live="polite">
        {lookupState === 'not-found' ? (
          <p className="text-text-secondary mt-2 text-sm">
            Cliente não encontrado. Preencha nome e telefone abaixo para um novo cadastro.
          </p>
        ) : null}
        {lookupState === 'error' ? (
          <p className="text-error mt-2 text-sm font-semibold">{lookupError}</p>
        ) : null}
      </div>
      {customerResults.length > 0 ? (
        <div
          className="border-border bg-surface mt-3 divide-y rounded-xl border"
          role="listbox"
          aria-label="Clientes encontrados"
        >
          {customerResults.map((customer) => (
            <button
              key={customer.id}
              type="button"
              role="option"
              aria-selected="false"
              onClick={() => selectCustomer(customer)}
              className="hover:bg-surface-secondary focus-visible:ring-brand-500 flex min-h-16 w-full items-center justify-between gap-3 p-3 text-left focus-visible:ring-2 focus-visible:outline-none"
            >
              <span>
                <strong className="block text-sm">{customer.name}</strong>
                <span className="text-text-secondary mt-0.5 block text-xs">{customer.phone}</span>
                <CustomerStaffNotes profile={customer.profile} className="mt-1" />
              </span>
              <span className="text-right">
                <strong className="block font-mono text-sm">
                  {customer.completedOrders} compra(s)
                </strong>
                {customer.classification ? (
                  <span className="text-text-secondary block text-xs">
                    {
                      {
                        NEW: 'Novo',
                        RECURRING: 'Recorrente',
                        LAPSED: 'Faz tempo que não pede',
                      }[customer.classification]
                    }
                  </span>
                ) : null}
              </span>
            </button>
          ))}
        </div>
      ) : null}
      {customerLookup ? (
        <div className="bg-success-light mt-3 rounded-xl p-3">
          <p className="text-success font-semibold">Cliente encontrado · {customerLookup.name}</p>
          <CustomerStaffNotes profile={customerLookup.profile} className="mt-2" />
          <p className="text-success mt-1 text-xs">
            {customerLookup.completedOrders} compra(s) concluída(s) ·{' '}
            {formatCurrency(customerLookup.totalSpent)}
            {customerLookup.lastOrderAt
              ? ` · última em ${new Intl.DateTimeFormat('pt-BR').format(new Date(customerLookup.lastOrderAt))}`
              : ''}
          </p>
          {customerLookup.v2Enabled && customerLookup.mostOrderedProductName ? (
            <p className="text-success mt-2 text-sm">
              <strong>Mais pedido:</strong> {customerLookup.mostOrderedProductName}
              {customerLookup.mostOrderedCount > 0
                ? ` · em ${customerLookup.mostOrderedCount} compras`
                : ''}
            </p>
          ) : null}
          {customerLookup.v2Enabled && customerLookup.usualOrder ? (
            <div className="border-success/25 mt-3 flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-success min-w-0 text-sm">
                <strong className="block">Pedido de sempre</strong>
                <span className="line-clamp-2">{customerLookup.usualOrder.summary}</span>
                <span className="block text-xs">
                  Repetido {customerLookup.usualOrder.occurrences} vezes
                </span>
              </p>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  openOrder({
                    kind: 'order',
                    orderId: customerLookup.usualOrder!.orderId,
                    keepCustomer: true,
                  })
                }
              >
                O de sempre
              </Button>
            </div>
          ) : null}
          {customerLookup.addresses.length > 0 ? (
            <div className="mt-2 grid gap-2">
              {customerLookup.addresses.map((saved) => (
                <button
                  key={saved.id}
                  type="button"
                  onClick={() => selectSavedAddress(saved)}
                  className="border-success/25 bg-surface focus-visible:ring-brand-500 min-h-12 rounded-lg border px-3 py-2 text-left text-sm focus-visible:ring-2 focus-visible:outline-none"
                >
                  <strong>
                    {saved.label === 'HOME'
                      ? 'Casa'
                      : saved.label === 'WORK'
                        ? 'Trabalho'
                        : 'Endereço'}
                  </strong>
                  <span className="text-text-secondary block">
                    {saved.street}, {saved.number}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-text-secondary mt-1 text-sm">Sem endereço salvo.</p>
          )}
        </div>
      ) : null}
      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className="text-sm font-semibold">
          Nome
          <Input
            className="mt-1"
            autoComplete="off"
            value={customerName}
            onChange={(event) => {
              setCustomerName(event.target.value);
              if (customerLookup && event.target.value !== customerLookup.name) {
                setCustomerId(undefined);
                setCustomerLookup(null);
              }
            }}
          />
        </label>
        <label className="text-sm font-semibold">
          Telefone
          <Input
            className="mt-1"
            inputMode="tel"
            autoComplete="off"
            value={customerPhone}
            aria-invalid={phoneIncomplete || undefined}
            onChange={(event) => changeCustomerPhone(event.target.value)}
            placeholder="Com DDD"
          />
          {phoneIncomplete ? (
            <span className="text-error mt-1 block text-xs font-normal">Telefone incompleto.</span>
          ) : null}
        </label>
        {deliveryFeeMode === 'ZONES' ? (
          <label className="text-sm font-semibold">
            Região de entrega
            <select
              className="border-border bg-surface focus-visible:ring-brand-500 mt-1 h-11 w-full rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
              value={address.deliveryZoneId}
              onChange={(event) => {
                const zone = deliveryZones.find((item) => item.id === event.target.value);
                setAddress((current) => ({
                  ...current,
                  deliveryZoneId: event.target.value,
                  customerAddressId: undefined,
                  neighborhood: current.neighborhood || zone?.name || '',
                }));
              }}
            >
              <option value="">Selecione</option>
              {deliveryZones.map((zone) => (
                <option key={zone.id} value={zone.id}>
                  {zone.name} · {formatCurrency(zone.fee)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="text-text-secondary self-end text-sm">
            {deliveryFeeMode === 'FIXED'
              ? 'Taxa de entrega fixa da loja.'
              : 'Taxa calculada pela distância até o CEP.'}
          </p>
        )}
        <label className="text-sm font-semibold">
          CEP
          <Input
            className="mt-1"
            inputMode="numeric"
            value={address.postalCode}
            aria-invalid={postalCodeIncomplete || undefined}
            onChange={(event) =>
              setAddress((current) => ({
                ...current,
                postalCode: event.target.value,
                customerAddressId: undefined,
              }))
            }
          />
          {postalCodeIncomplete ? (
            <span className="text-error mt-1 block text-xs font-normal">O CEP tem 8 números.</span>
          ) : null}
        </label>
        <label className="text-sm font-semibold">
          Rua
          <Input
            className="mt-1"
            value={address.street}
            onChange={(event) =>
              setAddress((current) => ({
                ...current,
                street: event.target.value,
                customerAddressId: undefined,
              }))
            }
          />
        </label>
        <label className="text-sm font-semibold">
          Número
          <Input
            className="mt-1"
            value={address.number}
            onChange={(event) =>
              setAddress((current) => ({
                ...current,
                number: event.target.value,
                customerAddressId: undefined,
              }))
            }
          />
        </label>
        <label className="text-sm font-semibold">
          Complemento
          <Input
            className="mt-1"
            value={address.complement}
            onChange={(event) =>
              setAddress((current) => ({
                ...current,
                complement: event.target.value,
                customerAddressId: undefined,
              }))
            }
          />
        </label>
        <label className="text-sm font-semibold">
          Bairro
          <Input
            className="mt-1"
            value={address.neighborhood}
            onChange={(event) =>
              setAddress((current) => ({
                ...current,
                neighborhood: event.target.value,
                customerAddressId: undefined,
              }))
            }
          />
        </label>
        <label className="text-sm font-semibold">
          Cidade
          <Input
            className="mt-1"
            value={address.city}
            onChange={(event) =>
              setAddress((current) => ({
                ...current,
                city: event.target.value,
                customerAddressId: undefined,
              }))
            }
          />
        </label>
        <label className="text-sm font-semibold">
          UF
          <Input
            className="mt-1 uppercase"
            maxLength={2}
            value={address.state}
            onChange={(event) =>
              setAddress((current) => ({
                ...current,
                state: event.target.value.toUpperCase(),
                customerAddressId: undefined,
              }))
            }
          />
        </label>
        <label className="text-sm font-semibold sm:col-span-2">
          Referência
          <Input
            className="mt-1"
            value={address.reference}
            onChange={(event) =>
              setAddress((current) => ({
                ...current,
                reference: event.target.value,
                customerAddressId: undefined,
              }))
            }
          />
        </label>
      </div>
      <label className="mt-3 flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={saveCustomerData}
          onChange={(event) => setSaveCustomerData(event.target.checked)}
          className="accent-garrafa-900 h-4 w-4"
        />
        Salvar cliente e endereço para próximos atendimentos
      </label>
      {loyaltyCard}
    </section>
  );
}
