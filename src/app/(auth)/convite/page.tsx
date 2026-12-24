import { InviteAcceptance } from './invite-acceptance';

export const metadata = {
  title: 'Convite da equipe',
  robots: { index: false, follow: false },
};

export default function InvitePage() {
  return <InviteAcceptance />;
}
