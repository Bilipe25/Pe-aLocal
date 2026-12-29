'use client';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Bike, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { formatCurrency as money } from '@/lib/utils';
import { privateStoreChannel } from '@/lib/pusher/channels';
import { getPusherClient, isPusherConfigured } from '@/lib/pusher/client';
import { readOffice, readStops, runCourier } from '../actions';
import { cents, type Command } from '../commands';

async function office(storeId: string) {
  const result = await readOffice(storeId);
  if (!result.success) throw Error(result.error.message);
  return result.data;
}
type Office = Awaited<ReturnType<typeof office>>;
type Submit = (b: Command) => Promise<boolean>;
function Configure({ data, submit }: { data: Office; submit: Submit }) {
  const [enabled, toggle] = useState(!!data.config?.enabled);
  const [selected, set] = useState(
    data.members.filter((m) => data.config?.links.some((l) => l.userId === m.id)).map((m) => m.id),
  );
  const [paid, pay] = useState(data.config?.fee != null);
  const [fee, setFee] = useState(((data.config?.fee ?? 0) / 100).toFixed(2).replace('.', ','));
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={enabled} onChange={(e) => toggle(e.target.checked)} />
        Ativar a operação de entregas nesta loja
      </label>
      <fieldset>
        <legend className="font-semibold">Quem pode entregar nesta loja?</legend>
        {data.members.map((m) => (
          <label key={m.id} className="flex min-h-10 items-center gap-2">
            <input
              type="checkbox"
              checked={selected.includes(m.id)}
              onChange={(e) =>
                set(e.target.checked ? [...selected, m.id] : selected.filter((id) => id !== m.id))
              }
            />
            {m.name}
          </label>
        ))}
      </fieldset>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={paid} onChange={(e) => pay(e.target.checked)} />
        Valor fixo por entrega
      </label>
      {paid && (
        <label>
          Valor por entrega (R$)
          <Input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} />
        </label>
      )}
      <Button
        disabled={(enabled && !selected.length) || (paid && cents(fee) <= 0)}
        onClick={() =>
          submit({ kind: 'configure', enabled, fee: paid ? cents(fee) : null, members: selected })
        }
      >
        Salvar configuração
      </Button>
    </div>
  );
}
function Settlement({ s, submit }: { s: Office['shifts'][number]; submit: Submit }) {
  const [amount, set] = useState('');
  const [note, write] = useState('');
  const [subtract, sign] = useState(false);
  const value = cents(amount);
  const diff = value - s.expected;
  const valid =
    value >= 0 && (!s.closed || value > 0) && ((!s.closed && diff === 0) || !!note.trim());
  return (
    <details className="border-border rounded-xl border p-3">
      <summary className="cursor-pointer font-semibold">
        {s.name} · {s.closed ? 'Acertado' : s.closing ? 'Aguardando acerto' : 'Em turno'} ·{' '}
        {money(s.expected)}
      </summary>
      <div className="mt-3 space-y-2">
        <p>
          Início em {new Date(s.started).toLocaleString('pt-BR')} · {s.count} entregas · {s.open} em
          andamento
        </p>
        <p>
          Troco inicial {money(s.initial)} · Dinheiro recebido {money(s.expected - s.initial)}
        </p>
        {!!s.earned && <p>Ganho separado {money(s.earned)}</p>}
        {s.entries.map((e) => (
          <p key={e.id}>
            {e.expected === null ? 'Correção' : 'Recebido'} {money(e.amount)} ·{' '}
            {new Date(e.createdAt).toLocaleString('pt-BR')} {e.note}
          </p>
        ))}
        {s.closed && (
          <p>
            Diferença atual {money(s.entries.reduce((sum, e) => sum + e.amount, 0) - s.expected)}
          </p>
        )}
        {s.closing && (
          <>
            {s.closed && (
              <select
                className="min-h-12"
                aria-label="Tipo de correção"
                value={subtract ? 'minus' : 'plus'}
                onChange={(e) => sign(e.target.value === 'minus')}
              >
                <option value="plus">Somar ao recebido</option>
                <option value="minus">Subtrair do recebido</option>
              </select>
            )}
            <label>
              {s.closed ? 'Valor da correção' : 'Quanto a loja recebeu?'} (R$)
              <Input inputMode="decimal" value={amount} onChange={(e) => set(e.target.value)} />
            </label>
            {!s.closed && value >= 0 && (
              <b role="status">
                {diff === 0
                  ? 'Valor correto'
                  : (diff < 0 ? 'Faltaram ' : 'Sobraram ') + money(Math.abs(diff))}
              </b>
            )}
            <Input
              value={note}
              placeholder="Observação"
              maxLength={500}
              onChange={(e) => write(e.target.value)}
            />
            <ConfirmDialog
              title={s.closed ? 'Registrar correção?' : 'Confirmar acerto?'}
              description={
                'Valor de ' +
                money(subtract ? -value : value) +
                '. Depois de confirmado, o registro não pode ser alterado.'
              }
              confirmLabel="Confirmar"
              trigger={
                <Button disabled={!valid}>
                  {s.closed ? 'Registrar correção' : 'Confirmar acerto'}
                </Button>
              }
              onConfirm={async () => {
                const ok = await submit({
                  kind: s.closed ? 'adjust' : 'settle',
                  shiftId: s.id,
                  amount: subtract ? -value : value,
                  note,
                });
                if (ok) {
                  set('');
                  write('');
                }
                return ok;
              }}
            />
          </>
        )}
      </div>
    </details>
  );
}
export function CourierOffice({ storeId }: { storeId: string }) {
  const { data, isError, refetch } = useQuery({
    queryKey: ['courier-office', storeId],
    queryFn: () => office(storeId),
    refetchInterval: 20000,
  });
  const [userId, choose] = useState('');
  const [amount, set] = useState('0');
  const [busy, lock] = useState(false);
  async function submit(body: Command) {
    lock(true);
    try {
      const result = await runCourier({ storeId, id: crypto.randomUUID(), body });
      if (!result.success) {
        toast.error(result.error.message);
        return false;
      }
      await refetch();
      toast.success('Registro salvo.');
      return true;
    } catch {
      toast.error('Confira a conexão e atualize antes de tentar de novo.');
      return false;
    } finally {
      lock(false);
    }
  }
  if (isError)
    return (
      <Button variant="outline" onClick={() => refetch()}>
        Recarregar acertos
      </Button>
    );
  if (!data) return <p role="status">Carregando acertos…</p>;
  if (!data.config && !data.members.length) return null;
  const available = data.members.filter(
    (m) =>
      data.config?.links.some((l) => l.userId === m.id) &&
      !data.shifts.some((s) => s.userId === m.id && !s.closed),
  );
  return (
    <details className="border-border bg-surface mb-5 rounded-2xl border p-4">
      <summary className="cursor-pointer font-bold">
        <Bike className="mr-2 inline" />
        Acertos de entregadores · {data.shifts.filter((s) => s.closing && !s.closed).length}{' '}
        pendentes
      </summary>
      <fieldset disabled={busy} className="mt-4 space-y-4">
        <details open={!data.config?.enabled}>
          <summary className="mb-3 cursor-pointer font-semibold">Configurar entregas</summary>
          <Configure data={data} submit={submit} />
        </details>
        {data.config?.enabled && available.length > 0 && (
          <div className="flex flex-wrap items-end gap-2">
            <select
              aria-label="Entregador"
              className="min-h-12"
              value={userId}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Escolher entregador</option>
              {available.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <label>
              Troco inicial (R$)
              <Input inputMode="decimal" value={amount} onChange={(e) => set(e.target.value)} />
            </label>
            <Button
              disabled={!userId || cents(amount) < 0}
              onClick={async () => {
                if (await submit({ kind: 'openFor', userId, initial: cents(amount) })) {
                  choose('');
                  set('0');
                }
              }}
            >
              Iniciar turno
            </Button>
          </div>
        )}
        {data.shifts.map((s) => (
          <Settlement key={s.id} s={s} submit={submit} />
        ))}
      </fieldset>
    </details>
  );
}
export function useStops(storeId: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: ['courier-stops', storeId],
    queryFn: async () => {
      const r = await readStops(storeId);
      if (!r.success) throw Error(r.error.message);
      return r.data;
    },
    refetchInterval: 15000,
    retry: false,
  });
}
export function IncidentAlerts({ storeId }: { storeId: string }) {
  const { data, refetch } = useStops(storeId);
  const client = useQueryClient();
  useEffect(() => {
    if (!isPusherConfigured()) return;
    const channel = getPusherClient().subscribe(privateStoreChannel(storeId));
    const update = () => void refetch();
    channel.bind('order-updated', update);
    return () => {
      channel.unbind('order-updated', update);
    };
  }, [refetch, storeId]);
  return data
    ?.filter((s) => s.issue)
    .map((s) => (
      <section
        key={s.orderId}
        className="bg-warning-light text-text-primary mb-3 rounded-xl border-2 border-amber-500 p-4"
        role="alert"
      >
        <h3 className="font-bold">
          <TriangleAlert className="mr-2 inline" />
          Problema na entrega #{s.order?.orderNumber}
        </h3>
        <p>
          {s.issue} {s.note}
        </p>
        <p className="my-2 text-sm">Abra o pedido para trocar o entregador ou cancelar.</p>
        <div className="flex flex-wrap gap-2">
          {(['retry', s.issue === 'Voltando para a loja' ? 'received' : 'return'] as const).map(
            (choice) => (
              <Button
                key={choice}
                variant="outline"
                onClick={async () => {
                  try {
                    const r = await runCourier({
                      storeId,
                      id: crypto.randomUUID(),
                      body: {
                        kind: 'resolve',
                        orderId: s.orderId,
                        assignedAt: s.assignedAt,
                        choice,
                      },
                    });
                    if (!r.success) toast.error(r.error.message);
                    await refetch();
                    void client.invalidateQueries({ queryKey: ['orders', storeId] });
                  } catch {
                    toast.error('Sem conexão. Tente novamente.');
                  }
                }}
              >
                {choice === 'retry'
                  ? 'Tentar de novo'
                  : choice === 'return'
                    ? 'Voltar para a loja'
                    : 'Confirmar retorno'}
              </Button>
            ),
          )}
        </div>
      </section>
    ));
}
