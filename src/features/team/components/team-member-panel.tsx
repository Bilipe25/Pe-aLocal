'use client';

import { CirclePause, CirclePlay, KeyRound, Loader2, UserMinus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Switch } from '@/components/ui/switch';
import {
  createMemberPinLinkAction,
  removeTeamMemberAction,
  updateTeamMemberAction,
} from '@/features/team/actions';
import {
  KitchenNotIncluded,
  TablesNotIncluded,
} from '@/features/team/components/kitchen-not-included';
import { RolePicker } from '@/features/team/components/role-picker';
import { TeamPanel } from '@/features/team/components/team-panel';
import {
  formatRecentMoment,
  PERMISSION_AREAS,
  ROLE_ORDER,
  ROLE_PRESENTATION,
} from '@/features/team/presentation';
import { formatPhone } from '@/lib/brazil';
import { cn, getInitials } from '@/lib/utils';
import type { UpdateTeamMemberInput } from '@/schemas/team';
import { adjustableAreas, type TeamPermissionArea, type TenantRole } from '@/server/permissions';
import type { TeamPinLink } from '@/server/services/team-invite.service';
import type { Team, TeamMember, TeamMemberActivity } from '@/server/services/team.service';

type Permissions = TeamMember['permissions'];

interface TeamMemberPanelProps {
  tenantId: string;
  team: Team;
  member: TeamMember;
  now: Date;
  timeZone: string;
  onRequestClose: () => void;
  onRemoved: () => void;
  onPinLink: (link: TeamPinLink) => void;
  onDirtyChange: (dirty: boolean) => void;
  extraActions?: ReactNode;
}

/** Quem não vê pedidos também não cancela, mesmo que o ajuste esteja ligado. */
function withDependencies(permissions: Permissions): Permissions {
  return permissions.orders ? permissions : { ...permissions, cancelOrders: false };
}

function samePermissions(a: Permissions, b: Permissions) {
  return PERMISSION_AREAS.every(({ area }) => a[area] === b[area]);
}

/** Detalhes de uma pessoa da equipe. */
export function TeamMemberPanel(props: TeamMemberPanelProps) {
  const { member, now, timeZone, onRequestClose } = props;

  return (
    <TeamPanel
      title={member.name}
      description={describeAccess(member, now, timeZone)}
      detail={member.email ?? (member.phone ? formatPhone(member.phone) : null)}
      leading={
        <span
          aria-hidden="true"
          className={cn(
            'grid size-12 shrink-0 place-items-center rounded-full font-semibold',
            ROLE_PRESENTATION[member.role].avatar,
          )}
        >
          {getInitials(member.name)}
        </span>
      }
      onRequestClose={onRequestClose}
    >
      {/* Depois de salvar, os dados novos do servidor recomeçam o rascunho. */}
      <MemberDetails
        key={`${member.id}:${member.role}:${JSON.stringify(member.permissions)}`}
        {...props}
      />
    </TeamPanel>
  );
}

function describeAccess(member: TeamMember, now: Date, timeZone: string) {
  if (member.status === 'BLOCKED') return 'Conta bloqueada';
  if (member.status === 'PAUSED') return 'Acesso pausado';
  if (member.pin === 'LOCKED') return 'PIN bloqueado depois de 5 erros';
  return member.lastAccessAt
    ? `Último acesso: ${formatRecentMoment(member.lastAccessAt, now, timeZone)}`
    : 'Sem registro de acesso';
}

function MemberDetails({
  tenantId,
  team,
  member,
  now,
  timeZone,
  onRemoved,
  onPinLink,
  onDirtyChange,
  extraActions,
}: TeamMemberPanelProps) {
  const router = useRouter();
  const [role, setRole] = useState<TenantRole>(member.role);
  const [permissions, setPermissions] = useState<Permissions>(member.permissions);
  const [saving, setSaving] = useState(false);

  const roleChanged = role !== member.role;
  // Proprietário, Cozinha e Entregador têm acesso fixo: não há o que ajustar.
  const areas = adjustableAreas(role);
  const fixedAccess = areas.length === 0;
  const permissionsChanged = !fixedAccess && !samePermissions(permissions, member.permissions);
  const dirty = member.canManage && (roleChanged || permissionsChanged);

  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  function chooseRole(nextRole: TenantRole) {
    setRole(nextRole);
    setPermissions(
      nextRole === member.role
        ? member.permissions
        : (team.roleDefaults[nextRole] ?? member.permissions),
    );
  }

  function togglePermission(area: TeamPermissionArea, allowed: boolean) {
    setPermissions((current) => {
      const next = { ...current, [area]: allowed };
      // O garçom cancela itens pela comanda, sem ver a Central de pedidos.
      return areas.includes('orders') ? withDependencies(next) : next;
    });
  }

  async function update(input: UpdateTeamMemberInput, success: string) {
    const result = await updateTeamMemberAction(tenantId, member.id, input);
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    toast.success(success);
    router.refresh();
    return true;
  }

  async function save() {
    setSaving(true);
    try {
      await update(
        {
          ...(roleChanged ? { role: role as UpdateTeamMemberInput['role'] } : {}),
          ...(fixedAccess
            ? {}
            : { permissions: Object.fromEntries(areas.map((area) => [area, permissions[area]])) }),
        },
        `Acesso de ${member.name} atualizado.`,
      );
    } catch {
      toast.error('Não foi possível salvar. Confira a conexão e tente de novo.');
    } finally {
      setSaving(false);
    }
  }

  async function createPinLink() {
    const result = await createMemberPinLinkAction(tenantId, member.id);
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    onPinLink(result.data);
    return true;
  }

  async function remove() {
    const result = await removeTeamMemberAction(tenantId, member.id);
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    toast.success(`${member.name} saiu da equipe.`);
    onRemoved();
    router.refresh();
    return true;
  }

  const paused = member.status === 'PAUSED';

  return (
    <>
      <div
        className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 pt-2 pb-5 sm:px-5"
        style={dirty ? undefined : { paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
      >
        <RoleSection team={team} member={member} role={role} onChange={chooseRole} />
        {role === 'KITCHEN' && !team.kitchenIncluded ? <KitchenNotIncluded /> : null}
        {role === 'WAITER' && !team.tablesIncluded ? <TablesNotIncluded /> : null}

        <section aria-labelledby="team-member-permissions">
          <h3 id="team-member-permissions" className="text-text-primary font-semibold">
            O que pode fazer
          </h3>
          {role === 'OWNER' ? (
            <p className="text-text-secondary mt-1 text-sm">
              Acesso completo à loja, incluindo pagamentos e equipe.
            </p>
          ) : fixedAccess ? (
            <p className="text-text-secondary mt-1 text-sm">
              {ROLE_PRESENTATION[role].summary} Para liberar mais, troque o papel.
            </p>
          ) : (
            <PermissionList
              areas={areas}
              ownScreen={role === 'WAITER'}
              permissions={permissions}
              disabled={!member.canManage || saving}
              onToggle={togglePermission}
            />
          )}
        </section>

        <RecentActivity tenantId={tenantId} memberId={member.id} now={now} timeZone={timeZone} />

        {member.canManage ? (
          <div className="space-y-2">
            {member.canCreatePin ? (
              <ConfirmDialog
                title={
                  member.pin === 'NONE'
                    ? `Criar acesso por PIN para ${member.name}?`
                    : `Gerar novo PIN para ${member.name}?`
                }
                description={
                  member.pin === 'NONE'
                    ? 'Você recebe um link para enviar. A pessoa abre no aparelho dela, cria o PIN e entra. O e-mail e a senha continuam valendo.'
                    : 'Você recebe um link para enviar. Quando a pessoa criar o PIN novo, o PIN e o aparelho antigos deixam de funcionar.'
                }
                confirmLabel="Gerar link"
                pendingLabel="Gerando…"
                onConfirm={createPinLink}
                trigger={
                  <Button variant="outline" className="h-11 w-full" disabled={dirty}>
                    <KeyRound aria-hidden="true" />
                    {member.pin === 'NONE' ? 'Criar acesso por PIN' : 'Gerar novo PIN'}
                  </Button>
                }
              />
            ) : null}
            {extraActions}
            <div className="grid grid-cols-2 gap-2">
              <ConfirmDialog
                title={paused ? `Reativar ${member.name}?` : `Pausar ${member.name}?`}
                description={
                  paused
                    ? 'A pessoa volta a entrar no painel com o mesmo papel e as mesmas permissões.'
                    : 'A pessoa deixa de acessar o painel até você reativar. O histórico e as permissões ficam guardados.'
                }
                confirmLabel={paused ? 'Reativar' : 'Pausar acesso'}
                onConfirm={() =>
                  update(
                    { isActive: paused },
                    paused
                      ? `Acesso de ${member.name} reativado.`
                      : `Acesso de ${member.name} pausado.`,
                  )
                }
                trigger={
                  <Button variant="outline" className="h-11">
                    {paused ? (
                      <CirclePlay aria-hidden="true" />
                    ) : (
                      <CirclePause aria-hidden="true" />
                    )}
                    {paused ? 'Reativar' : 'Pausar'}
                  </Button>
                }
              />
              <ConfirmDialog
                title={`Remover ${member.name} da equipe?`}
                description="A pessoa perde o acesso ao painel. Os pedidos e as vendas que ela fez continuam com o nome dela."
                confirmLabel="Remover"
                pendingLabel="Removendo…"
                destructive
                onConfirm={remove}
                trigger={
                  <Button variant="outline" className="text-error hover:text-error h-11">
                    <UserMinus aria-hidden="true" /> Remover
                  </Button>
                }
              />
            </div>
          </div>
        ) : (
          <p className="bg-surface-secondary text-text-secondary rounded-lg px-3 py-2.5 text-sm">
            {member.isSelf
              ? 'Este é o seu acesso. Ninguém muda o próprio acesso.'
              : `Só o suporte do ${MERCHANT_BRAND_NAME} muda o acesso de um proprietário.`}
          </p>
        )}
      </div>

      {dirty ? (
        <footer
          className="border-border bg-surface border-t px-4 pt-3 sm:px-5"
          style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
        >
          <Button size="lg" className="w-full" disabled={saving} aria-busy={saving} onClick={save}>
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {saving ? 'Salvando…' : 'Salvar'}
          </Button>
        </footer>
      ) : null}
    </>
  );
}

function RoleSection({
  team,
  member,
  role,
  onChange,
}: {
  team: Team;
  member: TeamMember;
  role: TenantRole;
  onChange: (role: TenantRole) => void;
}) {
  const name = useId();
  const options = ROLE_ORDER.filter(
    (option) => option === member.role || team.assignableRoles.includes(option),
  );
  const canGoBack = team.assignableRoles.includes(member.role);

  // Sem outra opção para escolher, o papel aparece só como informação.
  if (!member.canManage || options.length === 1) {
    const { label, icon: Icon } = ROLE_PRESENTATION[member.role];
    return (
      <section aria-labelledby={`${name}-title`}>
        <h3 id={`${name}-title`} className="text-text-primary font-semibold">
          Papel
        </h3>
        <p className="text-text-primary mt-2 flex items-center gap-2 text-sm">
          <Icon className="text-text-secondary size-5" aria-hidden="true" /> {label}
        </p>
      </section>
    );
  }

  return (
    <div>
      <RolePicker options={options} value={role} onChange={onChange} />
      {role !== member.role ? (
        <p role="status" className="text-text-secondary mt-2 text-sm">
          {canGoBack
            ? 'As permissões voltaram ao padrão do novo papel.'
            : `As permissões voltaram ao padrão do novo papel. Depois de salvar, só o suporte do ${MERCHANT_BRAND_NAME} pode devolver o papel de ${ROLE_PRESENTATION[member.role].label.toLocaleLowerCase('pt-BR')}.`}
        </p>
      ) : null}
    </div>
  );
}

function PermissionList({
  areas,
  ownScreen,
  permissions,
  disabled,
  onToggle,
}: {
  areas: readonly TeamPermissionArea[];
  /** O Garçom cancela itens na tela dele, sem ver os outros pedidos. */
  ownScreen: boolean;
  permissions: Permissions;
  disabled: boolean;
  onToggle: (area: TeamPermissionArea, allowed: boolean) => void;
}) {
  const id = useId();
  return (
    <ul className="divide-border mt-1 divide-y">
      {PERMISSION_AREAS.filter(({ area }) => areas.includes(area)).map(({ area, label, icon }) => {
        const Icon = icon;
        const needsOrders = area === 'cancelOrders' && !permissions.orders && !ownScreen;
        return (
          <li key={area} className="flex min-h-13 items-center gap-3 py-1">
            <Icon className="text-text-secondary size-5 shrink-0" aria-hidden="true" />
            <label htmlFor={`${id}-${area}`} className="text-text-primary min-w-0 flex-1 text-sm">
              {ownScreen ? 'Cancelar itens já enviados para a cozinha' : label}
              {needsOrders ? (
                <span className="text-text-secondary block text-xs">
                  Precisa ver e mudar pedidos
                </span>
              ) : null}
            </label>
            <Switch
              id={`${id}-${area}`}
              checked={permissions[area]}
              disabled={disabled || needsOrders}
              onCheckedChange={(allowed) => onToggle(area, allowed)}
            />
          </li>
        );
      })}
    </ul>
  );
}

async function fetchActivity(
  tenantId: string,
  memberId: string,
  signal: AbortSignal,
): Promise<TeamMemberActivity> {
  const response = await fetch(`/api/dashboard/team/${tenantId}/members/${memberId}/activity`, {
    signal,
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('Atividade indisponível.');
  const items = (await response.json()) as (Omit<TeamMemberActivity[number], 'createdAt'> & {
    createdAt: string;
  })[];
  return items.map((item) => ({ ...item, createdAt: new Date(item.createdAt) }));
}

function RecentActivity({
  tenantId,
  memberId,
  now,
  timeZone,
}: {
  tenantId: string;
  memberId: string;
  now: Date;
  timeZone: string;
}) {
  const [activity, setActivity] = useState<TeamMemberActivity | 'loading' | 'error'>('loading');

  useEffect(() => {
    const controller = new AbortController();
    fetchActivity(tenantId, memberId, controller.signal)
      .then(setActivity)
      .catch(() => {
        if (!controller.signal.aborted) setActivity('error');
      });
    return () => controller.abort();
  }, [tenantId, memberId]);

  return (
    <section aria-labelledby="team-member-activity" aria-busy={activity === 'loading'}>
      <h3 id="team-member-activity" className="text-text-primary font-semibold">
        Atividade recente
      </h3>
      {activity === 'loading' ? (
        <p className="text-text-secondary mt-2 text-sm">Carregando…</p>
      ) : activity === 'error' ? (
        <p className="text-text-secondary mt-2 text-sm">Não foi possível carregar a atividade.</p>
      ) : activity.length === 0 ? (
        <p className="text-text-secondary mt-2 text-sm">Nenhuma atividade registrada ainda.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {activity.map((item) => (
            <li key={item.id} className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-text-primary min-w-0">{item.text}</span>
              <time
                dateTime={item.createdAt.toISOString()}
                className="text-text-secondary shrink-0"
              >
                {formatRecentMoment(item.createdAt, now, timeZone)}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
