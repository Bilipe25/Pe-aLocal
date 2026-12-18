import { Bot, CircleDollarSign, Gauge, ThumbsDown, ThumbsUp, TriangleAlert } from 'lucide-react';

import { AI_FEEDBACK_REASONS, type AiFeedbackReason } from '@/domain/ai/feedback';
import { aiFeatureLabel } from '@/domain/ai/feature-labels';
import { cn } from '@/lib/utils';
import { getAdminAiUsage } from '@/server/services/admin-ai-usage.service';

export const metadata = { title: 'Uso de IA' };

const integer = new Intl.NumberFormat('pt-BR');
const usd = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'USD' });
const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 0 });

function dayLabel(day: string) {
  const [, month, date] = day.split('-');
  return `${date}/${month}`;
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Fortaleza',
  }).format(value);
}

function ratio(part: number, total: number) {
  return total > 0 ? part / total : 0;
}

function Meter({ value, label }: { value: number; label: string }) {
  const level = value >= 0.9 ? 'bg-error' : value >= 0.7 ? 'bg-warning' : 'bg-success';
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(Math.min(value, 1) * 100)}
      className="bg-surface-secondary mt-3 h-2 overflow-hidden rounded-full"
    >
      <div
        className={cn('h-full rounded-full', level)}
        style={{ width: `${Math.min(value, 1) * 100}%` }}
      />
    </div>
  );
}

export default async function AdminAiUsagePage() {
  const usage = await getAdminAiUsage();
  const { today, feedback } = usage;
  const neuronShare = ratio(today.neurons, today.neuronBudget);
  const paidShare = ratio(today.paidMicroUsd / 1_000_000, today.paidBudgetUsd);
  const maxCalls = Math.max(1, ...usage.days.map((day) => day.calls));
  const votes = feedback.up + feedback.down;

  return (
    <div className="space-y-8">
      <div>
        <p className="text-brand-600 text-sm font-medium">Plataforma</p>
        <h1 className="text-text-primary text-2xl font-bold">Uso de IA</h1>
        <p className="text-text-secondary mt-1 text-sm">
          Franquia do Workers AI, gasto com a reserva paga, funções mais usadas e a opinião dos
          lojistas. “Hoje” segue o dia UTC, igual à franquia (zera às 21h de Brasília).
        </p>
      </div>

      <section aria-label="Hoje" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <article className="border-border bg-surface rounded-xl border p-4">
          <p className="text-text-secondary flex items-center gap-2 text-sm">
            <Gauge className="text-info size-4" aria-hidden="true" /> Franquia grátis hoje
          </p>
          <p className="text-text-primary mt-2 text-2xl font-bold tabular-nums">
            {integer.format(today.neurons)}
            <span className="text-text-tertiary text-sm font-normal">
              {' '}
              / {integer.format(today.neuronBudget)} neurons
            </span>
          </p>
          <Meter value={neuronShare} label="Franquia de neurons usada hoje" />
        </article>
        <article className="border-border bg-surface rounded-xl border p-4">
          <p className="text-text-secondary flex items-center gap-2 text-sm">
            <CircleDollarSign className="text-warning size-4" aria-hidden="true" /> Reserva paga
            hoje
          </p>
          <p className="text-text-primary mt-2 text-2xl font-bold tabular-nums">
            {usd.format(today.paidMicroUsd / 1_000_000)}
            <span className="text-text-tertiary text-sm font-normal">
              {' '}
              / {usd.format(today.paidBudgetUsd)}
            </span>
          </p>
          <Meter value={paidShare} label="Teto da reserva paga usado hoje" />
        </article>
        <article className="border-border bg-surface rounded-xl border p-4">
          <p className="text-text-secondary flex items-center gap-2 text-sm">
            <Bot className="text-brand-600 size-4" aria-hidden="true" /> Chamadas hoje
          </p>
          <p className="text-text-primary mt-2 text-2xl font-bold tabular-nums">
            {integer.format(today.calls)}
          </p>
          <p
            className={cn(
              'mt-1 flex items-center gap-1 text-sm',
              today.errors ? 'text-error' : 'text-text-tertiary',
            )}
          >
            {today.errors ? <TriangleAlert className="size-3.5" aria-hidden="true" /> : null}
            {integer.format(today.errors)} com erro (
            {percent.format(ratio(today.errors, today.calls))})
          </p>
        </article>
        <article className="border-border bg-surface rounded-xl border p-4">
          <p className="text-text-secondary flex items-center gap-2 text-sm">
            <ThumbsUp className="text-success size-4" aria-hidden="true" /> Aprovação (30 dias)
          </p>
          <p className="text-text-primary mt-2 text-2xl font-bold tabular-nums">
            {votes ? percent.format(ratio(feedback.up, votes)) : '—'}
          </p>
          <p className="text-text-tertiary mt-1 text-sm">
            {feedback.available
              ? `${integer.format(feedback.up)} 👍 · ${integer.format(feedback.down)} 👎`
              : 'Tabela de avaliações ainda não criada'}
          </p>
        </article>
      </section>

      <section
        aria-labelledby="ai-days-title"
        className="border-border bg-surface rounded-xl border p-4 sm:p-5"
      >
        <h2 id="ai-days-title" className="text-text-primary font-bold">
          Últimos 7 dias
        </h2>
        <ol className="mt-4 grid h-40 grid-cols-7 items-end gap-2" aria-label="Chamadas por dia">
          {usage.days.map((day) => (
            <li key={day.day} className="flex h-full flex-col items-center justify-end gap-1">
              <span className="text-text-secondary text-xs tabular-nums">{day.calls}</span>
              <div
                className="bg-brand-500 w-full max-w-10 rounded-t-md"
                style={{ height: `${Math.max(2, (day.calls / maxCalls) * 100)}%` }}
                title={`${day.calls} chamadas, ${day.errors} com erro, ${integer.format(day.neurons)} neurons`}
              />
              <span className="text-text-tertiary text-xs">{dayLabel(day.day)}</span>
            </li>
          ))}
        </ol>
        <p className="sr-only">
          {usage.days
            .map((day) => `${dayLabel(day.day)}: ${day.calls} chamadas, ${day.errors} com erro`)
            .join('; ')}
        </p>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section
          aria-labelledby="ai-features-title"
          className="border-border bg-surface overflow-hidden rounded-xl border"
        >
          <h2 id="ai-features-title" className="text-text-primary p-4 font-bold sm:px-5">
            Por função (7 dias)
          </h2>
          {usage.features.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-secondary text-text-secondary text-left text-xs">
                  <tr>
                    <th scope="col" className="px-4 py-2 font-medium sm:px-5">
                      Função
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      Chamadas
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      Erros
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      Neurons
                    </th>
                    <th scope="col" className="px-4 py-2 text-right font-medium sm:px-5">
                      Tempo médio
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-border divide-y">
                  {usage.features.map((row) => (
                    <tr key={row.feature}>
                      <td className="px-4 py-2 sm:px-5">{aiFeatureLabel(row.feature)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {integer.format(row.calls)}
                      </td>
                      <td
                        className={cn(
                          'px-3 py-2 text-right tabular-nums',
                          row.errors && 'text-error',
                        )}
                      >
                        {integer.format(row.errors)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {integer.format(row.neurons)}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums sm:px-5">
                        {(row.averageLatencyMs / 1000).toLocaleString('pt-BR', {
                          maximumFractionDigits: 1,
                        })}{' '}
                        s
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-text-tertiary px-4 pb-4 text-sm sm:px-5">
              Nenhuma chamada nos últimos 7 dias.
            </p>
          )}
        </section>

        <section
          aria-labelledby="ai-stores-title"
          className="border-border bg-surface overflow-hidden rounded-xl border"
        >
          <h2 id="ai-stores-title" className="text-text-primary p-4 font-bold sm:px-5">
            Lojas que mais usam (7 dias)
          </h2>
          {usage.stores.length ? (
            <ul className="divide-border divide-y text-sm">
              {usage.stores.map((store) => (
                <li
                  key={store.storeId}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-5"
                >
                  <span className="min-w-0">
                    <span className="text-text-primary block truncate font-medium">
                      {store.storeName}
                    </span>
                    <span className="text-text-tertiary block truncate text-xs">
                      {store.tenantName}
                    </span>
                  </span>
                  <span className="text-text-secondary shrink-0 text-right tabular-nums">
                    {integer.format(store.calls)} chamadas
                    <span className="text-text-tertiary block text-xs">
                      {integer.format(store.neurons)} neurons
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-text-tertiary px-4 pb-4 text-sm sm:px-5">
              Nenhuma loja usou IA nos últimos 7 dias.
            </p>
          )}
        </section>
      </div>

      <section
        aria-labelledby="ai-down-title"
        className="border-border bg-surface rounded-xl border p-4 sm:p-5"
      >
        <h2 id="ai-down-title" className="text-text-primary flex items-center gap-2 font-bold">
          <ThumbsDown className="text-error size-4" aria-hidden="true" /> Respostas com 👎 (30 dias)
        </h2>
        <p className="text-text-secondary mt-1 text-sm">
          Use para ajustar o prompt e incluir casos no golden set (<code>npm run ai:golden</code>).
        </p>
        {feedback.byFeature.length ? (
          <p className="text-text-tertiary mt-2 text-xs">
            {feedback.byFeature
              .map((row) => `${aiFeatureLabel(row.feature)}: ${row.up} 👍 · ${row.down} 👎`)
              .join(' — ')}
          </p>
        ) : null}
        {feedback.recentDown.length ? (
          <ul className="mt-4 space-y-3">
            {feedback.recentDown.map((item) => (
              <li key={item.id} className="border-border rounded-lg border p-3 text-sm">
                <p className="text-text-tertiary text-xs">
                  {item.storeName} · {formatDate(item.createdAt)}
                  {item.reason
                    ? ` · ${AI_FEEDBACK_REASONS[item.reason as AiFeedbackReason] ?? item.reason}`
                    : ''}
                </p>
                <p className="text-text-primary mt-1 font-medium">
                  {item.question || '(sem pergunta)'}
                </p>
                <p className="text-text-secondary mt-1 line-clamp-4 whitespace-pre-line">
                  {item.answer}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-text-tertiary mt-4 text-sm">Nenhuma resposta reprovada no período.</p>
        )}
      </section>
    </div>
  );
}
