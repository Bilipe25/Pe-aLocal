'use client';

import { Check, CircleCheck, Loader2, Phone, Plus, Search } from 'lucide-react';
import { type Dispatch, type SetStateAction, useState } from 'react';

import { CustomerStaffNotes } from '@/components/shared/customer-staff-notes';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn, formatCurrency } from '@/lib/utils';

import { countLabel } from '../pos-client-utils';
import {
  EMPTY_POS_ADDRESS,
  type PosAddress,
  type PosCustomerLookup,
  type Workspace,
} from '../pos-types';

export type PosLookupState = 'idle' | 'loading' | 'not-found' | 'error';

/** Entrega: o telefone encontra o cliente; sem cadastro, os campos vêm em seguida. */
export function PosDeliveryForm({
  canLookupCustomer,
  customerSearch,
  onSearch,
  customerResults,
  lookupState,
  lookupError,
  selectCustomer,
  customerLookup,
  busy,
  openOrder,
  selectSavedAddress,
  customerName,
  setCustomerName,
  customerPhone,
  changeCustomerPhone,
  phoneComplete,
  phoneIncomplete,
  deliveryFeeMode,
  deliveryFee,
  deliveryZones,
  storeCity,
  storeState,
  address,
  setAddress,
  postalCodeIncomplete,
  saveCustomerData,
  setSaveCustomerData,
}: {
  canLookupCustomer: boolean;
  customerSearch: string;
  onSearch: (value: string) => void;
  customerResults: PosCustomerLookup[];
  lookupState: PosLookupState;
  lookupError: string | null;
  selectCustomer: (customer: PosCustomerLookup) => void;
  customerLookup: PosCustomerLookup | null;
  busy: boolean;
  openOrder: (next: { kind: 'order'; orderId: string; keepCustomer: boolean }) => void;
  selectSavedAddress: (saved: PosCustomerLookup['addresses'][number]) => void;
  customerName: string;
  setCustomerName: (value: string) => void;
  customerPhone: string;
  changeCustomerPhone: (value: string) => void;
  phoneComplete: boolean;
  phoneIncomplete: boolean;
  deliveryFeeMode: string;
  /** Taxa já calculada para este endereço. */
  deliveryFee: number | null;
  deliveryZones: Workspace['deliveryZones'];
  storeCity: string;
  storeState: string;
  address: PosAddress;
  setAddress: Dispatch<SetStateAction<PosAddress>>;
  postalCodeIncomplete: boolean;
  saveCustomerData: boolean;
  setSaveCustomerData: (value: boolean) => void;
}) {
  const [byName, setByName] = useState(false);
  const [changingCity, setChangingCity] = useState(false);
  // Cliente para quem a pessoa pediu "Outro endereço".
  const [otherAddressFor, setOtherAddressFor] = useState<string | null>(null);

  /** Mudar qualquer campo deixa de ser o endereço salvo e vira um endereço novo. */
  const change = (patch: Partial<PosAddress>) =>
    setAddress((current) => ({ ...current, ...patch, customerAddressId: undefined }));

  const saved = customerLookup?.addresses ?? [];
  const zone = deliveryZones.find((item) => item.id === address.deliveryZoneId);
  const typed = Boolean(address.street || address.number || address.neighborhood);
  const incomplete =
    (deliveryFeeMode === 'ZONES' && !zone) ||
    (deliveryFeeMode === 'DISTANCE' && !address.postalCode);
  const showAddress = customerLookup
    ? saved.length === 0 ||
      otherAddressFor === customerLookup.id ||
      (typed && (!address.customerAddressId || incomplete))
    : typed ||
      Boolean(customerName) ||
      !canLookupCustomer ||
      (phoneComplete && lookupState !== 'loading');
  const showCity =
    changingCity ||
    !storeCity ||
    !storeState ||
    (Boolean(address.city) && address.city !== storeCity) ||
    (Boolean(address.state) && address.state !== storeState);
  const field = (
    key: 'street' | 'number' | 'neighborhood' | 'reference' | 'complement',
    label: string,
    maxLength: number,
    className?: string,
  ) => (
    <label className={cn('text-sm font-semibold', className)}>
      {label}
      <Input
        className="mt-1 h-11"
        autoComplete="off"
        maxLength={maxLength}
        value={address[key]}
        onChange={(event) => change({ [key]: event.target.value })}
      />
    </label>
  );

  return (
    <section className="space-y-3" aria-label="Cliente e entrega">
      <label className="block text-sm font-semibold">
        Telefone do cliente
        <span className="relative mt-1 block">
          <Phone
            className="text-text-secondary pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            className="h-12 pl-10 text-base"
            inputMode="tel"
            autoComplete="off"
            value={customerPhone}
            aria-invalid={phoneIncomplete || undefined}
            onChange={(event) => changeCustomerPhone(event.target.value)}
            placeholder="Com DDD"
          />
        </span>
        {phoneIncomplete ? (
          <span className="text-text-secondary mt-1 block text-xs font-normal">
            Digite o telefone completo, com DDD.
          </span>
        ) : null}
      </label>

      <div aria-live="polite" className="empty:hidden">
        {lookupState === 'loading' ? (
          <p className="text-text-secondary flex items-center gap-2 text-sm">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Procurando o cliente
          </p>
        ) : lookupState === 'error' ? (
          <p className="text-error text-sm font-semibold">{lookupError}</p>
        ) : lookupState === 'not-found' ? (
          <p className="text-text-secondary text-sm">
            {byName && customerSearch
              ? 'Ninguém com esse nome. Comece pelo telefone.'
              : 'Cliente novo. Preencha os dados da entrega.'}
          </p>
        ) : customerLookup ? (
          <p className="text-success flex items-center gap-2 text-sm font-semibold">
            <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 wrap-anywhere">
              {customerLookup.name}
              {customerLookup.completedOrders > 0 ? ' já comprou aqui' : ''}
            </span>
          </p>
        ) : null}
      </div>

      {canLookupCustomer && !customerLookup && !phoneComplete ? (
        byName ? (
          <label className="block text-sm font-semibold">
            Nome do cliente
            <Input
              className="mt-1 h-11"
              type="search"
              autoComplete="off"
              autoFocus
              value={customerSearch}
              onChange={(event) => onSearch(event.target.value)}
              placeholder="Pelo menos 3 letras"
            />
          </label>
        ) : (
          <Button
            type="button"
            variant="ghost"
            className="text-brand-700 -ml-3 min-h-11"
            onClick={() => setByName(true)}
          >
            <Search aria-hidden="true" /> Buscar pelo nome
          </Button>
        )
      ) : null}
      {customerResults.length > 0 ? (
        <ul
          className="border-border divide-border divide-y rounded-xl border"
          aria-label="Clientes encontrados"
        >
          {customerResults.map((customer) => (
            <li key={customer.id}>
              <button
                type="button"
                onClick={() => {
                  setByName(false);
                  selectCustomer(customer);
                }}
                className="hover:bg-surface-secondary focus-visible:ring-brand-600 min-h-14 w-full rounded-xl p-3 text-left focus-visible:ring-2 focus-visible:outline-none"
              >
                <strong className="block text-sm wrap-anywhere">{customer.name}</strong>
                <span className="text-text-secondary block text-xs">
                  {customer.phone} · {countLabel(customer.completedOrders, 'compra', 'compras')}
                </span>
                <CustomerStaffNotes profile={customer.profile} className="mt-1" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {customerLookup ? (
        <>
          <CustomerStaffNotes profile={customerLookup.profile} />
          {customerLookup.completedOrders > 0 ? (
            <p className="text-text-secondary text-xs">
              {countLabel(customerLookup.completedOrders, 'compra', 'compras')} ·{' '}
              {formatCurrency(customerLookup.totalSpent)}
              {customerLookup.lastOrderAt
                ? ` · última em ${new Intl.DateTimeFormat('pt-BR').format(new Date(customerLookup.lastOrderAt))}`
                : ''}
              {customerLookup.v2Enabled && customerLookup.mostOrderedProductName
                ? ` · pede mais ${customerLookup.mostOrderedProductName}`
                : ''}
            </p>
          ) : null}
          {customerLookup.v2Enabled && customerLookup.usualOrder ? (
            <div className="border-border flex items-center justify-between gap-3 rounded-xl border p-3">
              <p className="min-w-0 text-sm">
                <strong className="block">Pedido de sempre</strong>
                <span className="text-text-secondary line-clamp-2">
                  {customerLookup.usualOrder.summary}
                </span>
              </p>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 shrink-0"
                disabled={busy}
                onClick={() =>
                  openOrder({
                    kind: 'order',
                    orderId: customerLookup.usualOrder!.orderId,
                    keepCustomer: true,
                  })
                }
              >
                Repetir
              </Button>
            </div>
          ) : null}
          {saved.length > 0 ? (
            <div className="grid gap-2" role="radiogroup" aria-label="Endereço da entrega">
              {saved.map((item) => {
                const selected = address.customerAddressId === item.id;
                const fee =
                  deliveryFeeMode === 'ZONES'
                    ? deliveryZones.find((candidate) => candidate.id === item.deliveryZoneId)?.fee
                    : selected
                      ? (deliveryFee ?? undefined)
                      : undefined;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => {
                      setOtherAddressFor(null);
                      setChangingCity(false);
                      selectSavedAddress(item);
                    }}
                    className={cn(
                      'border-border-strong focus-visible:ring-brand-600 flex min-h-14 items-start gap-3 rounded-xl border p-3 text-left text-sm focus-visible:ring-2 focus-visible:outline-none',
                      selected && 'border-garrafa-900! bg-garrafa-50',
                    )}
                  >
                    <span
                      className={cn(
                        'border-border-strong mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border',
                        selected && 'bg-garrafa-900 border-garrafa-900! text-white',
                      )}
                      aria-hidden="true"
                    >
                      {selected ? <Check className="size-3.5" /> : null}
                    </span>
                    <span className="min-w-0 wrap-anywhere">
                      <strong className="block">
                        {item.street}, {item.number}
                      </strong>
                      <span className="text-text-secondary block">
                        {[
                          item.neighborhood,
                          item.complement,
                          item.reference,
                          fee == null ? '' : `entrega ${formatCurrency(fee)}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
          {saved.length > 0 && !showAddress ? (
            <div className="flex flex-wrap gap-x-2">
              <Button
                type="button"
                variant="ghost"
                className="text-brand-700 -ml-3 min-h-11"
                onClick={() => {
                  setOtherAddressFor(customerLookup.id);
                  setAddress(EMPTY_POS_ADDRESS);
                }}
              >
                <Plus aria-hidden="true" /> Outro endereço
              </Button>
              {address.customerAddressId ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="text-brand-700 min-h-11"
                  onClick={() => change({})}
                >
                  Corrigir este
                </Button>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}

      {showAddress ? (
        <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-3">
          {customerLookup ? null : (
            <label className="col-span-2 text-sm font-semibold">
              Nome
              <Input
                className="mt-1 h-11"
                autoComplete="off"
                maxLength={100}
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
              />
            </label>
          )}
          {field('neighborhood', 'Bairro', 120, 'col-span-2')}
          {deliveryFeeMode === 'ZONES' ? (
            <div className="col-span-2">
              <label className="text-sm font-semibold" htmlFor="pos-delivery-zone">
                Região de entrega
              </label>
              <select
                id="pos-delivery-zone"
                aria-describedby="pos-delivery-zone-hint"
                className="border-border-strong bg-surface focus-visible:ring-brand-600 mt-1 h-11 w-full rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
                value={zone ? address.deliveryZoneId : ''}
                onChange={(event) => change({ deliveryZoneId: event.target.value })}
              >
                <option value="">Escolha a região</option>
                {deliveryZones.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {formatCurrency(item.fee)}
                  </option>
                ))}
              </select>
              <p id="pos-delivery-zone-hint" className="text-text-secondary mt-1 text-xs">
                A região define a taxa.
              </p>
            </div>
          ) : null}
          {/* Fora da cobrança por distância, só aparece se o endereço já trouxe um CEP. */}
          {deliveryFeeMode === 'DISTANCE' || address.postalCode ? (
            <div className="col-span-2">
              <label className="text-sm font-semibold" htmlFor="pos-delivery-postal-code">
                CEP
              </label>
              <Input
                id="pos-delivery-postal-code"
                aria-describedby="pos-delivery-postal-code-hint"
                className="mt-1 h-11"
                inputMode="numeric"
                autoComplete="off"
                value={address.postalCode}
                aria-invalid={postalCodeIncomplete || undefined}
                onChange={(event) => change({ postalCode: event.target.value })}
              />
              <p
                id="pos-delivery-postal-code-hint"
                className={cn('mt-1 text-xs', postalCodeIncomplete && 'text-error')}
              >
                {postalCodeIncomplete
                  ? 'O CEP tem 8 números.'
                  : deliveryFeeMode === 'DISTANCE'
                    ? 'A distância até o CEP define a taxa.'
                    : ''}
              </p>
            </div>
          ) : null}
          {field('street', 'Rua', 160)}
          {field('number', 'Número', 30)}
          {field('reference', 'Referência', 200, 'col-span-2')}
          {field('complement', 'Complemento (opcional)', 120, 'col-span-2')}
          {showCity ? (
            <>
              <label className="text-sm font-semibold">
                Cidade
                <Input
                  className="mt-1 h-11"
                  autoComplete="off"
                  maxLength={120}
                  placeholder={storeCity}
                  value={address.city}
                  onChange={(event) => change({ city: event.target.value })}
                />
              </label>
              <label className="text-sm font-semibold">
                UF
                <Input
                  className="mt-1 h-11 uppercase"
                  autoComplete="off"
                  maxLength={2}
                  placeholder={storeState}
                  value={address.state}
                  onChange={(event) => change({ state: event.target.value.toUpperCase() })}
                />
              </label>
            </>
          ) : (
            <p className="text-text-secondary col-span-2 flex min-h-11 items-center justify-between gap-2 text-sm">
              <span className="min-w-0 wrap-anywhere">
                Cidade: {storeCity} - {storeState}
              </span>
              <Button
                type="button"
                variant="ghost"
                className="text-brand-700 -mr-3 min-h-11"
                onClick={() => setChangingCity(true)}
              >
                Trocar cidade
              </Button>
            </p>
          )}
        </div>
      ) : null}

      {deliveryFeeMode !== 'ZONES' && deliveryFee != null ? (
        <p className="text-sm font-semibold">Taxa de entrega: {formatCurrency(deliveryFee)}</p>
      ) : null}
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={saveCustomerData}
          onChange={(event) => setSaveCustomerData(event.target.checked)}
          className="accent-garrafa-900 size-5 shrink-0"
        />
        <span>
          <span className="block font-semibold">Salvar cliente para a próxima vez</span>
          <span className="text-text-secondary block text-xs">
            Só para o atendimento. Não inscreve em promoções nem na fidelidade.
          </span>
        </span>
      </label>
    </section>
  );
}
