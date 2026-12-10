import { redirect } from 'next/navigation';

/** The front door of the system is the sign-in page. The public website lives at /shop. */
export default function RootPage() {
  redirect('/login');
}
