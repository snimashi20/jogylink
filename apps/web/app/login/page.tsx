import Link from 'next/link';
import { ArrowRight, Globe } from 'lucide-react';
import { getSession } from '../../lib/session';
import { SignOutButton } from '../admin/sign-out-button';
import { LoginForm } from './login-form';
import { AdminFeaturesLink } from './admin-features-link';
import { AdminFeaturesCorner } from './admin-features-corner';
import { LoginScene } from './login-scene';
import styles from './login.module.css';

export const metadata = { title: 'Sign in · JogyLink' };

/**
 * The sign-in page always shows first. If someone is already signed in on this browser we say so
 * and let them continue or sign out, instead of silently jumping into the admin.
 */
export default async function LoginPage() {
  const user = await getSession();
  return (
    <main className="flex min-h-screen">
      <AdminFeaturesCorner />
      <LoginScene />
      <section
        className={`${styles.formSide} relative flex w-full flex-col items-center justify-center px-5 py-10 lg:w-[34rem] lg:shrink-0 xl:w-[38rem]`}
      >
        {/* Small screens have no scene, so the brand sits above the card */}
        <div className="mb-8 flex items-center gap-3 lg:hidden">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand text-xl font-extrabold text-white shadow-level-2">
            J
          </span>
          <span className="text-h2 font-extrabold tracking-wide text-brand uppercase">
            JogyLink
          </span>
        </div>

        <div
          className={`${styles.card} ${styles.riseLate} w-full max-w-md rounded-[20px] border border-white/70 p-7 sm:p-9`}
        >
          {user ? (
            <>
              <h1 className="text-[28px] leading-tight font-extrabold tracking-tight text-charcoal">
                You are signed in
              </h1>
              <p className="mt-1.5 mb-7 text-body text-stone">
                Signed in as <strong className="text-charcoal">{user.name}</strong>. Carry on, or
                sign out to use a different account.
              </p>
              <div className="flex flex-wrap gap-3">
                <SignOutButton />
                <Link
                  href="/admin"
                  className="inline-flex h-9 items-center gap-2 rounded-control bg-brand px-4 text-body font-semibold text-white transition-colors hover:bg-brand-deep"
                >
                  Continue
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </>
          ) : (
            <>
              <h1 className="text-[28px] leading-tight font-extrabold tracking-tight text-charcoal">
                Welcome back
              </h1>
              <p className="mt-1.5 mb-7 text-body text-stone">
                Sign in to manage stock, credit and orders.
              </p>
              <LoginForm />
            </>
          )}
        </div>

        <div className="w-full max-w-md">
          <AdminFeaturesLink />
        </div>

        <Link
          href="/shop"
          className="mt-8 inline-flex items-center gap-2 rounded-full border border-sand bg-white/70 px-4 py-2 text-caption font-semibold text-charcoal transition-colors hover:border-brand/40 hover:text-brand-deep"
        >
          <Globe className="h-4 w-4" aria-hidden="true" />
          Visit the Jogy Products website
        </Link>
        <p className="mt-4 text-caption text-stone">Private system for Jogy Products staff.</p>
      </section>
    </main>
  );
}
