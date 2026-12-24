import { PageHeader } from '@/components/shared/page-header';
import { loadStorePageData } from '@/features/stores/page-access';
import { TeamDirectory } from '@/features/team/components/team-directory';
import { getStoreTeam } from '@/server/services/team.service';

export const metadata = { title: 'Equipe' };

export default async function StoreTeamPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const { tenantId, team, timeZone, storeCount } = await loadStorePageData(() =>
    getStoreTeam(storeId),
  );
  const total = team.members.length;
  const paused = team.members.filter((member) => member.status !== 'ACTIVE').length;
  const invites = team.invites.length;
  const summary = [
    total === 1 ? '1 pessoa' : `${total} pessoas`,
    ...(invites > 0
      ? [invites === 1 ? '1 convite pendente' : `${invites} convites pendentes`]
      : []),
    ...(paused > 0 ? [paused === 1 ? '1 pausada' : `${paused} pausadas`] : []),
  ].join(' · ');

  return (
    <div className={team.invitableRoles.length > 0 ? 'max-w-5xl pb-20 xl:pb-0' : 'max-w-5xl'}>
      <PageHeader
        title="Equipe"
        description={
          storeCount > 1 ? `${summary}. O acesso vale para todas as suas lojas.` : summary
        }
        backHref={`/dashboard/stores/${storeId}`}
      />
      <TeamDirectory tenantId={tenantId} team={team} now={new Date()} timeZone={timeZone} />
    </div>
  );
}
