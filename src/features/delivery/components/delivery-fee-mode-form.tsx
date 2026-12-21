'use client';

import { LocateFixed, MapPin, Route, Ruler, Tags } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';

import { FormMessage } from '@/components/shared/form-message';
import { FormSubmitButton } from '@/components/shared/form-submit-button';
import { PreservingForm } from '@/components/shared/preserving-form';
import { PriceInput } from '@/components/shared/price-input';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { distanceDeliveryFee } from '@/domain/delivery/distance-fee';
import { updateDeliveryFeeSettingsAction } from '@/features/delivery/actions';
import { formatCurrency } from '@/lib/utils';

export type DeliveryFeeMode = 'ZONES' | 'FIXED' | 'DISTANCE';

export interface DeliveryFeeSettings {
  deliveryFeeMode: DeliveryFeeMode;
  deliveryFixedFee: number;
  deliveryBaseFee: number;
  deliveryFeePerKm: number;
  deliveryMaxDistanceMeters: number | null;
  latitude: number | null;
  longitude: number | null;
  storeAddressLabel: string | null;
}

const MODES: { value: DeliveryFeeMode; title: string; description: string; icon: typeof Tags }[] = [
  {
    value: 'ZONES',
    title: 'Por região',
    description: 'Cada região (faixa de CEP) tem a própria taxa.',
    icon: MapPin,
  },
  {
    value: 'FIXED',
    title: 'Taxa fixa',
    description: 'O mesmo valor para qualquer endereço da cidade.',
    icon: Tags,
  },
  {
    value: 'DISTANCE',
    title: 'Por distância (km)',
    description: 'A taxa cresce com a distância até o CEP do cliente.',
    icon: Route,
  },
];

export function DeliveryFeeModeForm({
  settings,
  canEdit,
}: {
  settings: DeliveryFeeSettings;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<DeliveryFeeMode>(settings.deliveryFeeMode);
  const [error, setError] = useState<string | null>(null);
  const [coordinates, setCoordinates] = useState(
    settings.latitude !== null && settings.longitude !== null
      ? { latitude: settings.latitude, longitude: settings.longitude }
      : null,
  );
  const [locating, setLocating] = useState(false);
  const [baseFee, setBaseFee] = useState(settings.deliveryBaseFee / 100);
  const [feePerKm, setFeePerKm] = useState(settings.deliveryFeePerKm / 100);

  function useCurrentLocation() {
    if (!('geolocation' in navigator)) {
      toast.error('Este navegador não informa a localização.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        setCoordinates({
          latitude: Number(position.coords.latitude.toFixed(6)),
          longitude: Number(position.coords.longitude.toFixed(6)),
        });
        toast.success('Localização marcada. Salve para usar nas entregas.');
      },
      () => {
        setLocating(false);
        toast.error('Não foi possível obter a localização. Permita o acesso e tente de novo.');
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  async function handleSubmit(formData: FormData) {
    setError(null);
    const result = await updateDeliveryFeeSettingsAction(formData);
    if (!result.success) {
      setError(result.error.message);
      toast.error(result.error.message);
      return;
    }
    toast.success('Forma de cobrar a entrega salva.');
    router.refresh();
  }

  const example = (km: number) =>
    formatCurrency(
      distanceDeliveryFee({
        meters: km * 1000,
        baseFee: Math.round((Number(baseFee) || 0) * 100),
        feePerKm: Math.round((Number(feePerKm) || 0) * 100),
      }),
    );

  return (
    <section className="border-border bg-surface mb-6 rounded-xl border p-4 sm:p-5">
      <h2 className="text-text-primary text-base font-semibold">Como cobrar a entrega</h2>
      <p className="text-text-secondary mt-1 text-sm">
        Ao mudar a cobrança, as regiões cadastradas ficam salvas.
      </p>
      <PreservingForm action={handleSubmit} className="mt-4 space-y-4">
        <FormMessage message={error} />
        <fieldset disabled={!canEdit} className="space-y-4">
          <legend className="sr-only">Forma de cobrar a entrega</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {MODES.map((option) => {
              const Icon = option.icon;
              const checked = mode === option.value;
              return (
                <label
                  key={option.value}
                  className={`flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors ${
                    checked
                      ? 'border-brand-500 bg-brand-50'
                      : 'border-border hover:bg-surface-secondary'
                  }`}
                >
                  <input
                    type="radio"
                    name="deliveryFeeMode"
                    value={option.value}
                    checked={checked}
                    onChange={() => setMode(option.value)}
                    className="accent-brand-600 mt-1 h-4 w-4 shrink-0"
                  />
                  <span>
                    <span className="text-text-primary flex items-center gap-1.5 text-sm font-semibold">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      {option.title}
                    </span>
                    <span className="text-text-secondary mt-0.5 block text-sm">
                      {option.description}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>

          {/* Os campos dos outros modos vão junto, para não perder valores ao trocar. */}
          <div className={mode === 'FIXED' ? 'max-w-xs space-y-2' : 'hidden'}>
            <Label htmlFor="deliveryFixedFee">Taxa de entrega</Label>
            <PriceInput
              id="deliveryFixedFee"
              name="deliveryFixedFee"
              defaultPrice={settings.deliveryFixedFee / 100}
            />
          </div>

          <div className={mode === 'DISTANCE' ? 'space-y-4' : 'hidden'}>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="deliveryBaseFee">Taxa de saída</Label>
                <PriceInput
                  id="deliveryBaseFee"
                  name="deliveryBaseFee"
                  defaultPrice={settings.deliveryBaseFee / 100}
                  onChange={(event) => setBaseFee(Number(event.target.value.replace(',', '.')))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="deliveryFeePerKm">Valor por km</Label>
                <PriceInput
                  id="deliveryFeePerKm"
                  name="deliveryFeePerKm"
                  defaultPrice={settings.deliveryFeePerKm / 100}
                  onChange={(event) => setFeePerKm(Number(event.target.value.replace(',', '.')))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="deliveryMaxDistanceKm">Raio máximo (km)</Label>
                <Input
                  id="deliveryMaxDistanceKm"
                  name="deliveryMaxDistanceKm"
                  type="number"
                  inputMode="decimal"
                  min={0.1}
                  max={200}
                  step={0.1}
                  placeholder="Sem limite"
                  defaultValue={
                    settings.deliveryMaxDistanceMeters === null
                      ? ''
                      : settings.deliveryMaxDistanceMeters / 1000
                  }
                />
              </div>
            </div>
            <p className="text-text-secondary flex items-center gap-1.5 text-sm">
              <Ruler className="h-4 w-4 shrink-0" aria-hidden="true" />
              Exemplo: 2 km = {example(2)} · 5 km = {example(5)}. A distância é em linha reta até o
              CEP do cliente; o trajeto real costuma ser um pouco maior.
            </p>

            <div className="border-border rounded-lg border p-3">
              <p className="text-text-primary text-sm font-semibold">Ponto de saída das entregas</p>
              <p className="text-text-secondary mt-1 text-sm">
                {coordinates
                  ? `Localização marcada (${coordinates.latitude.toFixed(5)}, ${coordinates.longitude.toFixed(5)}).`
                  : settings.storeAddressLabel
                    ? `Usando o CEP da loja: ${settings.storeAddressLabel}.`
                    : 'Cadastre o endereço da loja ou marque a localização atual.'}
              </p>
              <input type="hidden" name="latitude" value={coordinates?.latitude ?? ''} />
              <input type="hidden" name="longitude" value={coordinates?.longitude ?? ''} />
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={useCurrentLocation}
                  disabled={!canEdit || locating}
                >
                  <LocateFixed className="h-4 w-4" aria-hidden="true" />
                  {locating ? 'Localizando…' : 'Usar minha localização atual'}
                </Button>
                {coordinates && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setCoordinates(null)}
                    disabled={!canEdit}
                  >
                    Usar o CEP da loja
                  </Button>
                )}
              </div>
              <p className="text-text-secondary mt-2 text-xs">
                Marque a localização estando na loja para a distância ficar mais precisa.
              </p>
            </div>
          </div>

          {mode === 'ZONES' && (
            <p className="text-text-secondary text-sm">
              As taxas vêm das regiões cadastradas logo abaixo.
            </p>
          )}
        </fieldset>
        {canEdit && (
          <div className="bg-surface sticky bottom-[var(--dashboard-bottom-nav-offset,0px)] z-20 flex justify-end py-2">
            <FormSubmitButton pendingLabel="Salvando…">Salvar forma de cobrança</FormSubmitButton>
          </div>
        )}
      </PreservingForm>
    </section>
  );
}
