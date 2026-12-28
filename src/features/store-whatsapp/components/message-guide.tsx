'use client';

import { Clock, Info } from 'lucide-react';
import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';

import type { WhatsappMessageKind } from '@/domain/store-whatsapp/messages';
import {
  detectGuideDevice,
  WHATSAPP_MESSAGE_INFO,
  type GuideDevice,
} from '@/features/store-whatsapp/guide';
import { cn } from '@/lib/utils';

import { RichText } from './parts';

const DEVICES: { value: GuideDevice; label: string }[] = [
  { value: 'android', label: 'Android' },
  { value: 'iphone', label: 'iPhone' },
];

const subscribeNever = () => () => undefined;
const currentDevice = () => detectGuideDevice(navigator.userAgent, navigator.maxTouchPoints);
const serverDevice = (): GuideDevice => 'android';

export function MessageGuide({ kind, storeId }: { kind: WhatsappMessageKind; storeId: string }) {
  const detected = useSyncExternalStore(subscribeNever, currentDevice, serverDevice);
  const [chosen, setChosen] = useState<GuideDevice | null>(null);
  const device = chosen ?? detected;
  const info = WHATSAPP_MESSAGE_INFO[kind];
  const NoteIcon = kind === 'CLOSED' ? Clock : Info;

  return (
    <div>
      <div
        role="group"
        aria-label="Seu celular"
        className="bg-surface-tertiary grid grid-cols-2 gap-1 rounded-xl p-1"
      >
        {DEVICES.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={device === value}
            onClick={() => setChosen(value)}
            className={cn(
              'focus-visible:ring-brand-600 min-h-11 rounded-lg text-[15px] font-semibold focus-visible:ring-2 focus-visible:outline-none',
              device === value
                ? 'bg-surface text-text-primary shadow-sm'
                : 'text-text-secondary hover:text-text-primary',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="border-border bg-surface mt-4 rounded-xl border p-4 xl:border-0 xl:p-0">
        <ol className="divide-border divide-y">
          {info.steps[device].map((item, index) => (
            <li key={index} className="flex gap-3.5 py-3 first:pt-0">
              <span
                aria-hidden="true"
                className="bg-garrafa-900 flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
              >
                {index + 1}
              </span>
              <p className="text-text-primary min-w-0 pt-0.5 text-[15px] leading-[1.45]">
                {item.desktop ? (
                  <>
                    <span className="xl:hidden">
                      <RichText>{item.text}</RichText>
                    </span>
                    <span className="hidden xl:inline">
                      <RichText>{item.desktop}</RichText>
                    </span>
                  </>
                ) : (
                  <RichText>{item.text}</RichText>
                )}
              </p>
            </li>
          ))}
        </ol>
        <div
          className={cn(
            'mt-1 flex gap-3 rounded-xl p-3.5 text-sm leading-[1.45]',
            kind === 'CLOSED' ? 'bg-warning-light text-[#5c3a05]' : 'bg-info-light text-[#1f4a6b]',
          )}
        >
          <NoteIcon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <div>
            <p>{info.note}</p>
            {kind === 'CLOSED' && (
              <Link
                href={`/dashboard/stores/${storeId}/hours`}
                className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
              >
                Ver o horário da loja
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
