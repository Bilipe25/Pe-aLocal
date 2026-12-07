'use client';

import { CalendarClock } from 'lucide-react';
import { useId, useMemo } from 'react';

import { formatScheduledDayLabel, formatScheduledTimeRange } from '@/features/stores/scheduling';
import { cn } from '@/lib/utils';
import type { PublicScheduledSlotDto, PublicStoreSchedulingDto } from '@/types/storefront';

interface ScheduledSlotPickerProps {
  scheduling: PublicStoreSchedulingDto;
  /** Loja fechada: o cliente precisa escolher um horário. */
  required: boolean;
  value: string | null;
  onChange: (startsAt: string | null) => void;
}

const optionClass =
  'focus-visible:ring-pimenta flex min-h-11 items-center justify-center rounded-xl border px-3 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none';

export function ScheduledSlotPicker({
  scheduling,
  required,
  value,
  onChange,
}: ScheduledSlotPickerProps) {
  const timeSelectId = useId();
  const days = useMemo(() => {
    const grouped = new Map<string, PublicScheduledSlotDto[]>();
    for (const slot of scheduling.slots) {
      const list = grouped.get(slot.localDate) ?? [];
      list.push(slot);
      grouped.set(slot.localDate, list);
    }
    return [...grouped.entries()].map(([localDate, slots]) => ({ localDate, slots }));
  }, [scheduling.slots]);
  const selectedSlot = scheduling.slots.find((slot) => slot.startsAt === value) ?? null;
  const selectedDay = selectedSlot?.localDate ?? days[0]?.localDate ?? null;
  const daySlots = days.find((day) => day.localDate === selectedDay)?.slots ?? [];
  const scheduled = value !== null;

  if (days.length === 0) return null;

  return (
    <fieldset className="space-y-3 border-0 p-0" data-testid="scheduled-slot-picker">
      <legend className="text-tinta flex items-center gap-2 text-base font-bold">
        <CalendarClock className="h-5 w-5" aria-hidden="true" />
        {required ? 'Agende seu pedido' : 'Quando você quer receber?'}
      </legend>
      {required && (
        <p className="text-text-muted text-sm">
          A loja está fechada agora. Escolha um horário e o pedido será preparado para ele.
        </p>
      )}

      {!required && (
        <div className="grid grid-cols-2 gap-3" role="group" aria-label="Momento do pedido">
          <button
            type="button"
            aria-pressed={!scheduled}
            onClick={() => onChange(null)}
            className={cn(
              optionClass,
              !scheduled
                ? 'storefront-selection-control storefront-selection-row text-tinta'
                : 'border-tinta/15 text-text-muted',
            )}
          >
            O quanto antes
          </button>
          <button
            type="button"
            aria-pressed={scheduled}
            onClick={() => onChange(scheduled ? value : (days[0]?.slots[0]?.startsAt ?? null))}
            className={cn(
              optionClass,
              scheduled
                ? 'storefront-selection-control storefront-selection-row text-tinta'
                : 'border-tinta/15 text-text-muted',
            )}
          >
            Agendar
          </button>
        </div>
      )}

      {scheduled && (
        <>
          <div
            className="flex gap-2 overflow-x-auto pb-1"
            role="group"
            aria-label="Dia do pedido agendado"
          >
            {days.map((day) => (
              <button
                key={day.localDate}
                type="button"
                aria-pressed={day.localDate === selectedDay}
                onClick={() => onChange(day.slots[0]?.startsAt ?? null)}
                className={cn(
                  optionClass,
                  'shrink-0 capitalize',
                  day.localDate === selectedDay
                    ? 'storefront-selection-control storefront-selection-row text-tinta'
                    : 'border-tinta/15 text-text-muted',
                )}
              >
                {formatScheduledDayLabel(day.localDate, scheduling.timeZone)}
              </button>
            ))}
          </div>
          <div className="space-y-1">
            <label htmlFor={timeSelectId} className="text-tinta text-sm font-semibold">
              Horário
            </label>
            <select
              id={timeSelectId}
              value={value ?? ''}
              onChange={(event) => onChange(event.target.value || null)}
              className="border-tinta/15 text-tinta focus-visible:ring-pimenta min-h-11 w-full rounded-xl border bg-white px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
            >
              {daySlots.map((slot) => (
                <option key={slot.startsAt} value={slot.startsAt}>
                  {formatScheduledTimeRange(
                    new Date(slot.startsAt),
                    new Date(slot.endsAt),
                    scheduling.timeZone,
                  )}
                </option>
              ))}
            </select>
          </div>
        </>
      )}
    </fieldset>
  );
}
