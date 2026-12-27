'use client';

import { ChevronRight, Search, UserPlus } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { InvitePanel, PinLinkPanel } from '@/features/team/components/invite-panel';
import { PendingInvites } from '@/features/team/components/pending-invites';
import { TeamMemberPanel } from '@/features/team/components/team-member-panel';
import { formatRecentMoment, ROLE_ORDER, ROLE_PRESENTATION } from '@/features/team/presentation';
import { cn, getInitials } from '@/lib/utils';
import type { TenantRole } from '@/server/permissions';
import type { TeamPinLink } from '@/server/services/team-invite.service';
import type { Team, TeamMember } from '@/server/services/team.service';

type Filter = 'ALL' | 'PAUSED' | TenantRole;

const STATUS_PRESENTATION = {
  ACTIVE: { label: 'Ativo', dot: 'bg-success' },
  PAUSED: { label: 'Pausado', dot: 'bg-text-muted' },
  BLOCKED: { label: 'Conta bloqueada', dot: 'bg-error' },
} as const;

function normalize(value: string) {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .trim();
}

function matchesFilter(member: TeamMember, filter: Filter) {
  if (filter === 'ALL') return true;
  if (filter === 'PAUSED') return member.status !== 'ACTIVE';
  return member.role === filter;
}

/**
 * Lista da equipe com busca, filtros e detalhes. É a mesma para o dono e para o
 * Super Admin; `compact` mantém as linhas curtas quando a lista divide a tela.
 */
export function TeamDirectory({
  tenantId,
  team,
  now,
  timeZone,
  compact = false,
  renderExtraActions,
}: {
  tenantId: string;
  team: Team;
  now: Date;
  timeZone: string;
  compact?: boolean;
  renderExtraActions?: (member: TeamMember) => ReactNode;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [inviting, setInviting] = useState(false);
  // O link só existe aqui, na tela de quem o gerou.
  const [pinLink, setPinLink] = useState<TeamPinLink | null>(null);
  // Para onde ir se a pessoa aceitar descartar o que não salvou.
  const [pendingId, setPendingId] = useState<string | null | undefined>(undefined);

  const { members } = team;
  const selected = members.find((member) => member.id === selectedId);
  const filters: { value: Filter; label: string }[] = [
    { value: 'ALL', label: 'Todos' },
    ...ROLE_ORDER.filter((role) => members.some((member) => member.role === role)).map((role) => ({
      value: role,
      label: ROLE_PRESENTATION[role].label,
    })),
    ...(members.some((member) => member.status !== 'ACTIVE')
      ? [{ value: 'PAUSED' as const, label: 'Pausados' }]
      : []),
  ];
  // O filtro some quando ninguém mais se encaixa nele; a lista volta a mostrar todos.
  const activeFilter = filters.some((option) => option.value === filter) ? filter : 'ALL';
  const search = normalize(query);
  const visible = members.filter(
    (member) => matchesFilter(member, activeFilter) && normalize(member.name).includes(search),
  );

  function open(memberId: string | null) {
    if (memberId === selectedId) return;
    if (dirty) return setPendingId(memberId);
    setInviting(false);
    setPinLink(null);
    setSelectedId(memberId);
  }

  function showPinLink(link: TeamPinLink) {
    setSelectedId(null);
    setInviting(false);
    setPinLink(link);
  }

  const canInvite = team.invitableRoles.length > 0;
  const panelOpen = Boolean(selected) || inviting || pinLink !== null;
  const columns = compact
    ? ''
    : '@2xl:grid @2xl:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.1fr)]';

  return (
    <div
      className={cn(
        '@container',
        // Largura que sobra entre o menu (15rem), o painel (26rem) e os respiros.
        !compact && panelOpen && 'xl:max-w-[calc(100vw-44.5rem)]',
      )}
    >
      {canInvite ? (
        <div
          data-catalog-bottom-bar={compact ? undefined : true}
          className={
            compact
              ? 'px-5 pt-4'
              : 'border-border bg-surface-secondary/95 fixed right-0 bottom-[var(--dashboard-bottom-nav-offset)] left-[var(--dashboard-rail-width,0px)] z-20 border-t px-4 py-2.5 backdrop-blur-md xl:static xl:mb-4 xl:border-0 xl:bg-transparent xl:p-0'
          }
        >
          <Button
            size="lg"
            className={compact ? 'w-full' : 'w-full xl:w-auto'}
            onClick={() => {
              if (dirty) return setPendingId(null);
              setSelectedId(null);
              setPinLink(null);
              setInviting(true);
            }}
          >
            <UserPlus aria-hidden="true" /> Convidar pessoa
          </Button>
        </div>
      ) : null}
      {team.invites.length > 0 ? (
        <PendingInvites
          tenantId={tenantId}
          invites={team.invites}
          canResend={canInvite}
          now={now}
          timeZone={timeZone}
          compact={compact}
          onPinLink={showPinLink}
        />
      ) : null}
      {members.length > 1 ? (
        <div className={cn('space-y-3', compact ? 'px-5 py-4' : 'mb-4')}>
          <div className="relative">
            <Search
              className="text-text-muted pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar por nome"
              aria-label="Buscar por nome"
              className="h-12 rounded-xl pl-11 text-base"
            />
          </div>
          <div
            role="group"
            aria-label="Filtrar a equipe"
            className="scrollbar-hide -m-1 flex gap-2 overflow-x-auto p-1 sm:flex-wrap"
          >
            {filters.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={activeFilter === option.value}
                onClick={() => setFilter(option.value)}
                className={cn(
                  'focus-visible:ring-brand-500 inline-flex h-11 shrink-0 items-center rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none',
                  activeFilter === option.value
                    ? 'bg-surface-inverse border-transparent text-white'
                    : 'border-border bg-surface text-text-primary hover:bg-surface-secondary',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div
        className={cn(
          'border-border bg-surface overflow-hidden',
          compact ? 'border-t' : 'rounded-xl border',
        )}
      >
        {compact || visible.length === 0 ? null : (
          <div
            aria-hidden="true"
            className={cn(
              'border-border text-text-secondary hidden gap-4 border-b px-5 py-3 text-sm',
              columns,
            )}
          >
            <span>Nome</span>
            <span>Papel</span>
            <span>Status</span>
            <span>Último acesso</span>
          </div>
        )}
        {visible.length === 0 ? (
          <p role="status" className="text-text-secondary px-5 py-10 text-center text-sm">
            {members.length === 0 ? 'Ninguém na equipe ainda.' : 'Ninguém encontrado.'}
          </p>
        ) : (
          <ul className="divide-border divide-y">
            {visible.map((member) => (
              <li key={member.id}>
                <MemberRow
                  member={member}
                  selected={member.id === selectedId}
                  now={now}
                  timeZone={timeZone}
                  columns={columns}
                  onOpen={() => open(member.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>

      {selected ? (
        <TeamMemberPanel
          tenantId={tenantId}
          team={team}
          member={selected}
          now={now}
          timeZone={timeZone}
          onRequestClose={() => open(null)}
          onRemoved={() => setSelectedId(null)}
          onPinLink={showPinLink}
          onDirtyChange={setDirty}
          extraActions={renderExtraActions?.(selected)}
        />
      ) : null}
      {inviting ? (
        <InvitePanel
          tenantId={tenantId}
          team={team}
          onCreated={showPinLink}
          onRequestClose={() => setInviting(false)}
        />
      ) : null}
      {pinLink ? (
        <PinLinkPanel link={pinLink} teamName={team.name} onRequestClose={() => setPinLink(null)} />
      ) : null}
      <ConfirmDialog
        open={pendingId !== undefined}
        onOpenChange={(isOpen) => {
          if (!isOpen) setPendingId(undefined);
        }}
        title="Descartar as mudanças?"
        description="O que você mudou no acesso desta pessoa ainda não foi salvo."
        confirmLabel="Descartar"
        cancelLabel="Continuar editando"
        destructive
        onConfirm={() => setSelectedId(pendingId ?? null)}
      />
    </div>
  );
}

function MemberRow({
  member,
  selected,
  now,
  timeZone,
  columns,
  onOpen,
}: {
  member: TeamMember;
  selected: boolean;
  now: Date;
  timeZone: string;
  columns: string;
  onOpen: () => void;
}) {
  const role = ROLE_PRESENTATION[member.role];
  const status = STATUS_PRESENTATION[member.status];
  const lastAccess = member.isSelf
    ? 'agora mesmo'
    : member.lastAccessAt
      ? formatRecentMoment(member.lastAccessAt, now, timeZone)
      : null;
  const wide = columns !== '';
  const faded = member.status !== 'ACTIVE' && 'opacity-60';

  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={selected}
      onClick={onOpen}
      className={cn(
        'focus-visible:ring-brand-600 flex min-h-18 w-full items-center gap-3 px-4 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset sm:px-5 @2xl:gap-4',
        columns,
        selected ? 'bg-brand-50' : 'hover:bg-surface-secondary',
      )}
    >
      <span className="flex min-w-0 flex-1 items-center gap-3">
        <span
          aria-hidden="true"
          className={cn(
            'grid size-11 shrink-0 place-items-center rounded-full text-sm font-semibold',
            role.avatar,
            faded,
          )}
        >
          {getInitials(member.name)}
        </span>
        <span className="min-w-0">
          <span className="text-text-primary block leading-5 font-semibold wrap-anywhere">
            {member.name}
            {member.isSelf ? ' (você)' : ''}
          </span>
          <span className={cn('text-text-secondary block text-sm', wide && '@2xl:hidden')}>
            {member.status === 'ACTIVE'
              ? lastAccess
                ? `Acessou ${lastAccess}`
                : 'Sem registro'
              : member.status === 'PAUSED'
                ? 'Acesso pausado'
                : status.label}
          </span>
        </span>
      </span>
      <span className="shrink-0">
        <Badge variant={role.badge} className="py-1">
          {role.label}
        </Badge>
      </span>
      {wide ? (
        <>
          <span className="text-text-primary hidden items-center gap-2 text-sm @2xl:flex">
            <span aria-hidden="true" className={cn('size-2 rounded-full', status.dot)} />
            {status.label}
          </span>
          <span className="text-text-secondary hidden items-center justify-between gap-2 text-sm @2xl:flex">
            <span className="first-letter:uppercase">{lastAccess ?? 'Sem registro'}</span>
            <ChevronRight className="text-text-muted size-5 shrink-0" aria-hidden="true" />
          </span>
        </>
      ) : null}
    </button>
  );
}
