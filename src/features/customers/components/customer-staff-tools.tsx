'use client';

import { Ban, Merge, Pencil, Save, Search, ShieldCheck, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  findCustomerMergeCandidatesAction,
  mergeCustomersAction,
  setCustomerBlockedAction,
  updateCustomerContactAction,
  updateCustomerNotesAction,
} from '@/features/customers/actions';

const SUGGESTED_TAGS = ['VIP', 'Alergia', 'Sem cebola', 'Paga na entrega', 'Entregar na portaria'];

type ActionResultLike = { success: true } | { success: false; error: { message: string } };

function useCustomerAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  function run(action: () => Promise<ActionResultLike>, successMessage: string, after?: () => void) {
    startTransition(async () => {
      const result = await action();
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      toast.success(successMessage);
      after?.();
      router.refresh();
    });
  }
  return { pending, run };
}

export function CustomerNotesEditor({
  customerId,
  note,
  tags,
}: {
  customerId: string;
  note: string | null;
  tags: string[];
}) {
  const [draftNote, setDraftNote] = useState(note ?? '');
  const [draftTags, setDraftTags] = useState<string[]>(tags);
  const [newTag, setNewTag] = useState('');
  const { pending, run } = useCustomerAction();
  const dirty = draftNote !== (note ?? '') || draftTags.join('|') !== tags.join('|');

  function addTag(value: string) {
    const tag = value.replace(/\s+/gu, ' ').trim().slice(0, 24);
    if (!tag) return;
    if (draftTags.some((item) => item.toLowerCase() === tag.toLowerCase())) return;
    if (draftTags.length >= 8) {
      toast.error('Use no máximo 8 marcadores.');
      return;
    }
    setDraftTags([...draftTags, tag]);
    setNewTag('');
  }

  return (
    <div className="mt-2 grid gap-3">
      <p className="text-text-secondary text-sm">
        Só a equipe vê. Aparece no pedido da Central e no PDV.
      </p>
      <div className="grid gap-2">
        <Label htmlFor="customer-tag-input">Marcadores</Label>
        {draftTags.length ? (
          <ul className="flex flex-wrap gap-2">
            {draftTags.map((tag) => (
              <li
                key={tag}
                className="bg-warning-light text-warning inline-flex items-center gap-1 rounded-full py-1 pr-1 pl-3 text-xs font-semibold"
              >
                {tag}
                <button
                  type="button"
                  onClick={() => setDraftTags(draftTags.filter((item) => item !== tag))}
                  className="hover:bg-surface inline-flex size-6 items-center justify-center rounded-full"
                  aria-label={`Tirar marcador ${tag}`}
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex gap-2">
          <Input
            id="customer-tag-input"
            value={newTag}
            maxLength={24}
            placeholder="Ex.: Alergia a amendoim"
            onChange={(event) => setNewTag(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                addTag(newTag);
              }
            }}
          />
          <Button type="button" variant="outline" onClick={() => addTag(newTag)}>
            Adicionar
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          {SUGGESTED_TAGS.filter(
            (tag) => !draftTags.some((item) => item.toLowerCase() === tag.toLowerCase()),
          ).map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => addTag(tag)}
              className="border-border text-text-secondary hover:bg-surface-secondary min-h-9 rounded-full border px-3 text-xs"
            >
              + {tag}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="customer-note">Anotação</Label>
        <textarea
          id="customer-note"
          value={draftNote}
          maxLength={500}
          rows={3}
          onChange={(event) => setDraftNote(event.target.value)}
          placeholder="Ex.: alérgico a amendoim; prefere que liguem ao chegar."
          className="border-border bg-surface focus-visible:ring-brand-500 rounded-lg border p-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
        />
        <p className="text-text-muted text-xs">{draftNote.length}/500</p>
      </div>
      <div>
        <Button
          type="button"
          disabled={pending || !dirty}
          onClick={() =>
            run(
              () => updateCustomerNotesAction(customerId, { note: draftNote, tags: draftTags }),
              'Anotação salva.',
            )
          }
        >
          <Save aria-hidden="true" />
          {pending ? 'Salvando…' : 'Salvar'}
        </Button>
      </div>
    </div>
  );
}

export function CustomerContactEditor({
  customerId,
  name,
  phone,
}: {
  customerId: string;
  name: string;
  phone: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(name);
  const [draftPhone, setDraftPhone] = useState(phone);
  const { pending, run } = useCustomerAction();

  if (!editing) {
    return (
      <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
        <Pencil aria-hidden="true" />
        Editar nome e telefone
      </Button>
    );
  }
  return (
    <form
      className="mt-3 grid gap-3 sm:max-w-md"
      onSubmit={(event) => {
        event.preventDefault();
        run(
          () => updateCustomerContactAction(customerId, { name: draftName, phone: draftPhone }),
          'Dados do cliente atualizados.',
          () => setEditing(false),
        );
      }}
    >
      <div className="grid gap-2">
        <Label htmlFor="customer-edit-name">Nome</Label>
        <Input
          id="customer-edit-name"
          value={draftName}
          maxLength={120}
          required
          onChange={(event) => setDraftName(event.target.value)}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="customer-edit-phone">Telefone com DDD</Label>
        <Input
          id="customer-edit-phone"
          inputMode="tel"
          value={draftPhone}
          maxLength={30}
          required
          onChange={(event) => setDraftPhone(event.target.value)}
        />
      </div>
      <p className="text-text-secondary text-xs">
        Os pedidos antigos continuam com o nome e o telefone de quando foram feitos.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'Salvando…' : 'Salvar'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={() => {
            setDraftName(name);
            setDraftPhone(phone);
            setEditing(false);
          }}
        >
          Cancelar
        </Button>
      </div>
    </form>
  );
}

export function CustomerBlockControl({
  customerId,
  blockedAt,
  blockedReason,
}: {
  customerId: string;
  blockedAt: string | null;
  blockedReason: string | null;
}) {
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const { pending, run } = useCustomerAction();

  if (blockedAt) {
    return (
      <div className="mt-2">
        <p className="text-error text-sm font-semibold">
          Bloqueado desde{' '}
          {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' }).format(new Date(blockedAt))}
          {blockedReason ? ` · ${blockedReason}` : ''}
        </p>
        <p className="text-text-secondary mt-1 text-sm">
          Pedidos pelo cardápio com este telefone são recusados com “Fale com a loja”. No balcão
          (PDV) você ainda pode atender.
        </p>
        <Button
          type="button"
          variant="outline"
          className="mt-3"
          disabled={pending}
          onClick={() =>
            run(() => setCustomerBlockedAction(customerId, { blocked: false }), 'Cliente desbloqueado.')
          }
        >
          <ShieldCheck aria-hidden="true" />
          {pending ? 'Desbloqueando…' : 'Desbloquear'}
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-2">
      <p className="text-text-secondary text-sm">
        Para golpe ou trote: o cardápio passa a recusar pedidos com este telefone.
      </p>
      {confirming ? (
        <div className="bg-error-light mt-3 grid gap-3 rounded-lg p-3">
          <div className="grid gap-2">
            <Label htmlFor="customer-block-reason">Motivo (só a equipe vê)</Label>
            <Input
              id="customer-block-reason"
              value={reason}
              maxLength={200}
              placeholder="Ex.: trote, pedido não pago"
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="destructive"
              disabled={pending}
              onClick={() =>
                run(
                  () => setCustomerBlockedAction(customerId, { blocked: true, reason }),
                  'Cliente bloqueado.',
                  () => setConfirming(false),
                )
              }
            >
              {pending ? 'Bloqueando…' : 'Bloquear cliente'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() => setConfirming(false)}
            >
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" variant="outline" className="mt-3" onClick={() => setConfirming(true)}>
          <Ban aria-hidden="true" />
          Bloquear cliente
        </Button>
      )}
    </div>
  );
}

type Candidate = { id: string; name: string; phone: string; orderCount: number };

export function CustomerMergeTool({
  customerId,
  customerName,
}: {
  customerId: string;
  customerName: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [selected, setSelected] = useState<Candidate | null>(null);
  const [pending, startTransition] = useTransition();

  function find(term: string) {
    startTransition(async () => {
      const result = await findCustomerMergeCandidatesAction(customerId, term);
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      setCandidates(result.data);
      setSelected(null);
    });
  }

  function merge(candidate: Candidate) {
    startTransition(async () => {
      const result = await mergeCustomersAction(customerId, candidate.id);
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      toast.success('Fichas juntadas.');
      setOpen(false);
      setCandidates(null);
      setSelected(null);
      router.refresh();
    });
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        className="mt-3"
        onClick={() => {
          setOpen(true);
          find('');
        }}
      >
        <Merge aria-hidden="true" />
        Juntar fichas duplicadas
      </Button>
    );
  }

  return (
    <div className="mt-3 grid gap-3">
      <form
        className="flex gap-2 sm:max-w-md"
        onSubmit={(event) => {
          event.preventDefault();
          find(search);
        }}
      >
        <label className="relative flex-1">
          <span className="sr-only">Buscar outra ficha por nome ou telefone</span>
          <Search
            className="text-text-muted pointer-events-none absolute top-3.5 left-3 h-4 w-4"
            aria-hidden="true"
          />
          <Input
            className="pl-10"
            value={search}
            maxLength={80}
            placeholder="Nome ou telefone da outra ficha"
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <Button type="submit" variant="outline" disabled={pending}>
          Buscar
        </Button>
      </form>
      {candidates === null ? null : candidates.length ? (
        <ul className="border-border divide-y rounded-xl border">
          {candidates.map((candidate) => (
            <li key={candidate.id} className="flex items-center justify-between gap-3 p-3">
              <span className="text-sm">
                <strong className="block">{candidate.name}</strong>
                <span className="text-text-secondary">
                  {candidate.phone} · {candidate.orderCount}{' '}
                  {candidate.orderCount === 1 ? 'pedido' : 'pedidos'}
                </span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() => setSelected(candidate)}
              >
                Escolher
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-text-secondary text-sm">
          Nenhuma outra ficha parecida. Busque pelo nome ou telefone.
        </p>
      )}
      {selected ? (
        <div className="bg-warning-light rounded-lg p-3">
          <p className="text-sm font-semibold">
            Juntar “{selected.name}” ({selected.phone}) dentro de “{customerName}”?
          </p>
          <p className="text-text-secondary mt-1 text-sm">
            Os pedidos, endereços e anotações passam para esta ficha, que fica com o nome e o
            telefone atuais. A outra ficha é apagada. Não dá para desfazer.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" disabled={pending} onClick={() => merge(selected)}>
              {pending ? 'Juntando…' : 'Juntar fichas'}
            </Button>
            <Button type="button" variant="ghost" disabled={pending} onClick={() => setSelected(null)}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : null}
      <div>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Fechar
        </Button>
      </div>
    </div>
  );
}
