import { requireUser } from '../../../lib/session';
import { ProfileView } from './profile-view';

export const metadata = { title: 'My profile · JogyLink' };

export default async function ProfilePage() {
  const user = await requireUser();
  if (user.role !== 'owner') return null;
  return <ProfileView user={user} />;
}
