'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { CircleCheck, KeyRound, ShieldCheck, UserRound } from 'lucide-react';
import { Button, FormField } from '@jogylink/ui';
import type { User } from '@jogylink/shared';
import { ApiError, callApi } from '../../../lib/client-api';
import {
  memberSince,
  validatePasswordChange,
  type PasswordChangeErrors,
} from '../../../lib/profile-form';

function Card({
  icon,
  title,
  intro,
  children,
}: {
  icon: ReactNode;
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-card border border-border bg-card p-6 shadow-level-1">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand">
          {icon}
        </span>
        <div>
          <h2 className="text-h3 font-bold text-foreground">{title}</h2>
          <p className="text-caption text-stone">{intro}</p>
        </div>
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function Notice({ tone, children }: { tone: 'ok' | 'bad'; children: ReactNode }) {
  return (
    <p
      role={tone === 'bad' ? 'alert' : 'status'}
      className={`flex items-start gap-2 rounded-xl px-3.5 py-3 text-caption font-medium ${
        tone === 'ok' ? 'bg-safe/10 text-safe' : 'border border-alarm/25 bg-alarm/[0.06] text-alarm'
      }`}
    >
      {tone === 'ok' ? (
        <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      ) : null}
      {children}
    </p>
  );
}

function failure(err: unknown): string {
  if (err instanceof ApiError && err.status === 429) {
    return 'Too many wrong attempts. Wait a few minutes, then try again.';
  }
  if (err instanceof ApiError && err.status === 400 && err.message) return err.message;
  if (err instanceof ApiError && err.status === 0) return err.message;
  return 'Something went wrong on our side. Try again in a moment.';
}

export function ProfileView({ user }: { user: User }) {
  const initials = user.name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="relative overflow-hidden rounded-[20px] bg-gradient-to-br from-brand via-[#b8001f] to-[#7d0016] p-7 text-white shadow-level-2">
        <div
          aria-hidden="true"
          className="absolute -top-12 -right-8 h-48 w-48 rounded-full bg-gold/25 blur-3xl"
        />
        <div className="relative flex items-center gap-5">
          <span className="grid h-20 w-20 shrink-0 place-items-center rounded-full bg-white text-[28px] font-extrabold text-brand shadow-level-2">
            {initials}
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-[28px] leading-tight font-extrabold tracking-tight">
              {user.name}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-body text-white/85">
              <span>@{user.username}</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-caption font-semibold capitalize ring-1 ring-white/25">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {user.role}
              </span>
            </p>
            <p className="mt-1 text-caption text-white/70">
              Member since {memberSince(user.createdAt)}
            </p>
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-6">
        <NameCard user={user} />
        <PasswordCard />
      </div>
    </div>
  );
}

function NameCard({ user }: { user: User }) {
  const [name, setName] = useState(user.name);
  const [saved, setSaved] = useState(user.name);
  const [error, setError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  const changed = name.trim() !== saved;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (name.trim() === '') return setError('Enter your name.');
    setError(undefined);
    setFormError(null);
    setDone(false);
    setPending(true);
    try {
      const updated = await callApi<User>('PATCH', '/auth/me', { name: name.trim() });
      setSaved(updated.name);
      setName(updated.name);
      setDone(true);
    } catch (err) {
      setFormError(failure(err));
    }
    setPending(false);
  }

  return (
    <Card
      icon={<UserRound className="h-5 w-5" aria-hidden="true" />}
      title="Your details"
      intro="The name shown in the menu and on records you create."
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <FormField
          label="Name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setDone(false);
          }}
          error={error}
          autoComplete="name"
        />
        <FormField
          label="Username"
          value={user.username}
          disabled
          helperText="Your username can only be changed by whoever sets up the system."
          readOnly
        />
        {formError ? <Notice tone="bad">{formError}</Notice> : null}
        {done ? <Notice tone="ok">Saved. Your name is updated.</Notice> : null}
        <div className="flex justify-end">
          {changed ? (
            <Button type="submit" loading={pending} loadingLabel="Saving…">
              Save changes
            </Button>
          ) : (
            <Button type="submit" disabled disabledReason="Change your name first">
              Save changes
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}

function PasswordCard() {
  const blank = { current: '', next: '', confirm: '' };
  const [values, setValues] = useState(blank);
  const [errors, setErrors] = useState<PasswordChangeErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  const set = (key: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setValues({ ...values, [key]: e.target.value });
    setDone(false);
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const problems = validatePasswordChange(values);
    setErrors(problems);
    setFormError(null);
    setDone(false);
    if (Object.keys(problems).length > 0) return;
    setPending(true);
    try {
      await callApi('POST', '/auth/me/password', {
        currentPassword: values.current,
        newPassword: values.next,
      });
      setValues(blank);
      setDone(true);
    } catch (err) {
      setFormError(failure(err));
    }
    setPending(false);
  }

  return (
    <Card
      icon={<KeyRound className="h-5 w-5" aria-hidden="true" />}
      title="Change password"
      intro="Use at least 8 characters. You stay signed in on this device."
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <FormField
          label="Current password"
          type="password"
          autoComplete="current-password"
          value={values.current}
          onChange={set('current')}
          error={errors.current}
        />
        <FormField
          label="New password"
          type="password"
          autoComplete="new-password"
          value={values.next}
          onChange={set('next')}
          error={errors.next}
          helperText="At least 8 characters."
        />
        <FormField
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          value={values.confirm}
          onChange={set('confirm')}
          error={errors.confirm}
        />
        {formError ? <Notice tone="bad">{formError}</Notice> : null}
        {done ? (
          <Notice tone="ok">Password changed. Use the new one next time you sign in.</Notice>
        ) : null}
        <div className="flex justify-end">
          <Button type="submit" loading={pending} loadingLabel="Saving…">
            Change password
          </Button>
        </div>
      </form>
    </Card>
  );
}
