import { OfflineBanner, ToastHost } from '@jogylink/ui';
import type { ReactNode } from 'react';
import { requireUser } from '../../lib/session';
import { Sidebar } from './sidebar';
import { TopHeader } from './top-header';
import { SignOutButton } from './sign-out-button';

/**
 * Everything in this route group needs a signed-in OWNER. The web admin is the owner's tool;
 * workers use the POS app. The API enforces roles on its own too: this only decides what to show.
 *
 * Shell layout (sidebar rail + white top bar) mirrors OneShop POS so the two systems read the
 * same way; the colours stay JogyLink's.
 */
// The owner admin is private: never list it in search results.
export const metadata = { robots: { index: false, follow: false } };

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();

  if (user.role !== 'owner') {
    return (
      <div className="min-h-screen bg-background">
        <main className="mx-auto max-w-xl px-4 py-16 text-center">
          <h1 className="text-h1 font-bold">This area is for the owner</h1>
          <p className="mt-2 text-body text-muted-foreground">
            Workers use the JogyLink POS app. Sign out and ask the owner if you need access here.
          </p>
          <div className="mt-6 flex justify-center">
            <SignOutButton />
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        {/*
         * C13, above the header so it is the first thing read. The admin has no outbox: when
         * the network is gone, an edit here is lost rather than queued, so the owner needs to
         * know before they type, not after they press Save.
         */}
        <OfflineBanner />
        <TopHeader user={{ name: user.name, role: user.role }} signOut={<SignOutButton />} />
        <main className="flex-1 overflow-x-hidden">{children}</main>
      </div>
      {/* C11. Mounted once for the whole group; without a host every toast() is dropped. */}
      <ToastHost />
    </div>
  );
}
