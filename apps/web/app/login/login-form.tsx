'use client';

import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { CircleHelp, Eye, EyeOff, KeyRound, Lock, TriangleAlert, User } from 'lucide-react';
import { Button } from '@jogylink/ui';

/** Messages say what went wrong and how to fix it (UI Design Guide, forms). */
const MESSAGES = {
  401: 'That username or password is not right. Check them and try again.',
  429: 'Too many wrong attempts. Wait 15 minutes, then try again.',
  network: 'Could not reach the server. Check your connection and try again.',
  other: 'Something went wrong on our side. Try again in a moment.',
} as const;

export function LoginForm() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const helpId = useId();

  const missing = username.trim() === '' || password === '';

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (missing || pending) return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch('/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (res.ok) {
        router.replace('/admin');
        router.refresh();
        return;
      }
      setError(res.status === 401 || res.status === 429 ? MESSAGES[res.status] : MESSAGES.other);
    } catch {
      setError(MESSAGES.network);
    }
    setPending(false);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      <Field label="Username" icon={<User className="h-5 w-5" aria-hidden="true" />}>
        {(id) => (
          <input
            id={id}
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={INPUT}
          />
        )}
      </Field>

      <Field
        label="Password"
        icon={<Lock className="h-5 w-5" aria-hidden="true" />}
        trailing={
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            aria-label={revealed ? 'Hide password' : 'Show password'}
            aria-pressed={revealed}
            className="absolute top-1/2 right-1.5 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-lg text-stone transition-colors hover:bg-sand/60 hover:text-charcoal focus-visible:outline-2 focus-visible:outline-brand"
          >
            {revealed ? (
              <EyeOff className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Eye className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        }
      >
        {(id) => (
          <input
            id={id}
            name="password"
            type={revealed ? 'text' : 'password'}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={error ? true : undefined}
            className={`${INPUT} pr-14`}
          />
        )}
      </Field>

      {error && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-alarm/25 bg-alarm/[0.06] px-3.5 py-3 text-caption font-medium text-alarm"
        >
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}

      {missing ? (
        <Button type="submit" disabled disabledReason="Enter your username and password">
          Sign in
        </Button>
      ) : (
        <Button type="submit" loading={pending} loadingLabel="Signing in…">
          Sign in
        </Button>
      )}

      <div className="border-t border-sand pt-4 text-center">
        <button
          type="button"
          onClick={() => setHelpOpen((v) => !v)}
          aria-expanded={helpOpen}
          aria-controls={helpId}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-caption font-semibold text-brand-deep hover:underline focus-visible:outline-2 focus-visible:outline-brand"
        >
          <CircleHelp className="h-4 w-4" aria-hidden="true" />
          Forgot your password?
        </button>
        {helpOpen && (
          <div
            id={helpId}
            className="mt-3 rounded-xl bg-cream p-4 text-left text-caption leading-relaxed text-charcoal"
          >
            <p className="flex items-start gap-2">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
              <span>
                <strong>Worker?</strong> Ask the owner. They choose a new password for you in{' '}
                <em>Users → Reset password</em> and give it to you in person.
              </span>
            </p>
            <p className="mt-2.5 flex items-start gap-2">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
              <span>
                <strong>Owner?</strong> Whoever set up the system can reset it. See “Reset a
                forgotten password” in <code>docs/hosting.md</code>.
              </span>
            </p>
            <p className="mt-2.5 text-stone">
              There is no self sign-up: accounts are only created by the owner.
            </p>
          </div>
        )}
      </div>
    </form>
  );
}

const INPUT =
  'h-12 w-full rounded-xl border border-sand bg-white pr-3 pl-11 text-body text-charcoal shadow-[inset_0_1px_2px_rgba(35,31,32,0.04)] outline-offset-0 transition-[border-color,box-shadow] placeholder:text-stone hover:border-stone/60 focus:border-brand focus:shadow-[0_0_0_4px_rgba(228,0,43,0.12)] focus:outline-none aria-[invalid=true]:border-alarm';

/** A labelled input with a leading icon and an optional trailing control (the eye button). */
function Field({
  label,
  icon,
  trailing,
  children,
}: {
  label: string;
  icon: ReactNode;
  trailing?: ReactNode;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-caption font-semibold tracking-wide text-charcoal">
        {label}
      </label>
      <div className="group relative">
        <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-stone transition-colors group-focus-within:text-brand">
          {icon}
        </span>
        {children(id)}
        {trailing}
      </div>
    </div>
  );
}
