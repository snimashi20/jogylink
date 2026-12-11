'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  CircleCheck,
  CircleSlash,
  KeyRound,
  Pencil,
  Plus,
  Power,
  PowerOff,
  ShieldCheck,
  Smartphone,
  Users as UsersIcon,
} from 'lucide-react';
import { Button, ConfirmDialog } from '@jogylink/ui';
import type { User } from '@jogylink/shared';
import { ApiError, callApi } from '../../../lib/client-api';
import { Avatar, PageHeader, Pill, StatTile } from '../_components/page-header';
import { RowButton } from '../_components/row-button';
import { AddUserDialog, EditUserDialog, ResetPasswordDialog, ROLE_LABEL } from './user-dialogs';

// Fixed time zone so the server and the browser always print the same date.
const date = (d: Date | string) =>
  new Date(d).toLocaleDateString('en-GB', { timeZone: 'Asia/Colombo', dateStyle: 'medium' });

/** Screen A14: who can sign in, and as what. Owner only. */
export function UsersView({ users, currentUserId }: { users: User[]; currentUserId: string }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [resetting, setResetting] = useState<User | null>(null);
  const [deactivating, setDeactivating] = useState<User | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const ownerCount = users.filter((u) => u.role === 'owner').length;
  const workerCount = users.length - ownerCount;
  const offCount = users.filter((u) => !u.active).length;

  async function setActive(user: User, active: boolean, notify = true) {
    setNotice(null);
    try {
      await callApi('PATCH', `/users/${user.id}`, { active });
      router.refresh();
    } catch (err) {
      const why =
        err instanceof ApiError && err.status === 409
          ? err.message
          : err instanceof ApiError && err.status === 0
            ? err.message
            : 'Try again.';
      if (notify) {
        setNotice({
          kind: 'error',
          text: `Could not switch ${user.name} ${active ? 'on' : 'off'}. ${why}`,
        });
      }
      throw err;
    }
  }

  const saved = () => router.refresh();

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <PageHeader
        eyebrow="System"
        title="Users"
        description="Owners use this website. Workers sign in on the POS app. Switching someone off locks them out at once and keeps their history."
        action={
          <Button
            onClick={() => setAdding(true)}
            className="bg-gold! text-charcoal! shadow-level-2 hover:bg-gold! hover:brightness-95"
          >
            <Plus aria-hidden className="size-4" /> Add user
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile
          icon={<UsersIcon />}
          label="People"
          value={users.length}
          hint={offCount > 0 ? `${offCount} turned off` : 'Everyone can sign in'}
        />
        <StatTile
          icon={<ShieldCheck />}
          label="Admin access"
          value={ownerCount}
          hint="Full access"
        />
        <StatTile
          icon={<Smartphone />}
          label="POS app"
          value={workerCount}
          hint="Van and counter"
        />
      </div>

      {notice ? (
        <p
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-control border px-3 py-2 text-body ${
            notice.kind === 'error'
              ? 'border-alarm/30 bg-alarm/5 text-alarm'
              : 'border-safe/30 bg-safe/5 text-safe'
          }`}
        >
          {notice.text}
        </p>
      ) : null}

      <div className="overflow-x-auto rounded-card border border-sand bg-white shadow-level-1">
        <table className="w-full text-left text-body">
          <caption className="sr-only">People who can sign in</caption>
          <thead className="border-b border-sand bg-cream text-caption font-semibold tracking-wide text-stone uppercase">
            <tr>
              <th scope="col" className="px-4 py-3">
                Name
              </th>
              <th scope="col" className="px-4 py-3">
                Username
              </th>
              <th scope="col" className="px-4 py-3">
                Role
              </th>
              <th scope="col" className="px-4 py-3">
                Status
              </th>
              <th scope="col" className="px-4 py-3">
                Added
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const isSelf = u.id === currentUserId;
              return (
                <tr
                  key={u.id}
                  className={`border-b border-sand transition-colors last:border-0 hover:bg-cream/60 ${u.active ? '' : 'bg-cream/40 text-stone'}`}
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <Avatar name={u.name} tone={u.role === 'owner' ? 'brand' : 'gold'} />
                      <span className="font-semibold">
                        {u.name}
                        {isSelf ? (
                          <span className="ml-2 text-caption font-normal text-stone">(you)</span>
                        ) : null}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded bg-sand/60 px-1.5 py-0.5 font-mono text-caption">
                      {u.username}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <Pill
                      tone={u.role === 'owner' ? 'brand' : 'gold'}
                      icon={u.role === 'owner' ? <ShieldCheck /> : <Smartphone />}
                    >
                      {ROLE_LABEL[u.role]}
                    </Pill>
                  </td>
                  <td className="px-4 py-3">
                    {u.active ? (
                      <Pill tone="safe" icon={<CircleCheck />}>
                        Active
                      </Pill>
                    ) : (
                      <Pill tone="muted" icon={<CircleSlash />}>
                        Switched off
                      </Pill>
                    )}
                  </td>
                  <td className="px-4 py-3 text-stone">{date(u.createdAt)}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-2">
                      <RowButton
                        icon={<Pencil />}
                        aria-label={`Edit ${u.name}`}
                        onClick={() => setEditing(u)}
                      >
                        Edit
                      </RowButton>
                      <RowButton
                        icon={<KeyRound />}
                        aria-label={`Reset password for ${u.name}`}
                        onClick={() => setResetting(u)}
                      >
                        Reset password
                      </RowButton>
                      {u.active ? (
                        isSelf ? (
                          <RowButton
                            tone="danger"
                            icon={<PowerOff />}
                            disabled
                            disabledReason="You cannot switch off your own account"
                            aria-label={`Switch off ${u.name}`}
                          >
                            Switch off
                          </RowButton>
                        ) : (
                          <RowButton
                            tone="danger"
                            icon={<PowerOff />}
                            aria-label={`Switch off ${u.name}`}
                            onClick={() => setDeactivating(u)}
                          >
                            Switch off
                          </RowButton>
                        )
                      ) : (
                        <RowButton
                          tone="success"
                          icon={<Power />}
                          aria-label={`Switch on ${u.name}`}
                          onClick={() => setActive(u, true).catch(() => undefined)}
                        >
                          Switch on
                        </RowButton>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Plain blocks (not a table), so this guide never counts as a table row */}
      <section aria-label="What each role can do" className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-card border border-sand bg-white p-5 shadow-level-1">
          <p className="flex items-center gap-2 text-h3 font-semibold">
            <ShieldCheck aria-hidden className="size-5 text-brand" /> Admin website
          </p>
          <p className="mt-2 text-body text-stone">
            Products and prices, goods received, stock, credit, returns, reports, users and
            settings. Everything the business runs on.
          </p>
        </div>
        <div className="rounded-card border border-sand bg-white p-5 shadow-level-1">
          <p className="flex items-center gap-2 text-h3 font-semibold">
            <Smartphone aria-hidden className="size-5 text-brand" /> POS app
          </p>
          <p className="mt-2 text-body text-stone">
            Load the van, bill shops, take payments and capture signatures, even without a signal.
            Nothing here can change prices or users.
          </p>
        </div>
      </section>

      <AddUserDialog open={adding} onOpenChange={setAdding} onSaved={saved} />
      <EditUserDialog
        user={editing}
        isSelf={editing?.id === currentUserId}
        onOpenChange={(open) => !open && setEditing(null)}
        onSaved={saved}
      />
      <ResetPasswordDialog
        user={resetting}
        onOpenChange={(open) => !open && setResetting(null)}
        onDone={(u) =>
          setNotice({
            kind: 'ok',
            text: `Password changed for ${u.name}. Tell them the new one in person.`,
          })
        }
      />
      <ConfirmDialog
        open={deactivating !== null}
        onOpenChange={(open) => !open && setDeactivating(null)}
        confirmLabel="Switch off"
        message={`${deactivating?.name ?? 'This person'} will be signed out and cannot sign in again until you switch them back on. Their history is kept.`}
        describeError={(err) => (err instanceof ApiError && err.message ? err.message : undefined)}
        onConfirm={async () => {
          if (deactivating) await setActive(deactivating, false, false);
        }}
      />
    </div>
  );
}
