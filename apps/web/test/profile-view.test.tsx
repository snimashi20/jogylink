// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '@jogylink/shared';
import { ProfileView } from '../app/admin/profile/profile-view';

const user: User = {
  id: '3f0c2f0e-8a77-4d0e-9a55-0c8f4f6f0a11',
  name: 'Owner',
  username: 'owner',
  role: 'owner',
  active: true,
  createdAt: new Date('2026-12-01T05:00:00Z'),
};

const reply = (status: number, body: unknown = {}) =>
  vi
    .fn()
    .mockResolvedValue(
      status === 204
        ? new Response(null, { status })
        : new Response(JSON.stringify(body), { status }),
    );

beforeEach(() => vi.unstubAllGlobals());

describe('ProfileView', () => {
  it('shows who is signed in', () => {
    render(<ProfileView user={user} />);
    expect(screen.getByRole('heading', { name: 'Owner' })).toBeInTheDocument();
    expect(screen.getByText('@owner')).toBeInTheDocument();
    expect(screen.getByText(/member since 1 december 2026/i)).toBeInTheDocument();
  });

  it('will not send a password change that does not match', async () => {
    const fetchMock = reply(204);
    vi.stubGlobal('fetch', fetchMock);
    render(<ProfileView user={user} />);
    const u = userEvent.setup();
    await u.type(screen.getByLabelText('Current password'), 'old-pass-1');
    await u.type(screen.getByLabelText('New password'), 'new-pass-22');
    await u.type(screen.getByLabelText('Confirm new password'), 'new-pass-33');
    await u.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText(/do not match/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('changes the password and clears the boxes', async () => {
    const fetchMock = reply(204);
    vi.stubGlobal('fetch', fetchMock);
    render(<ProfileView user={user} />);
    const u = userEvent.setup();
    await u.type(screen.getByLabelText('Current password'), 'old-pass-1');
    await u.type(screen.getByLabelText('New password'), 'new-pass-22');
    await u.type(screen.getByLabelText('Confirm new password'), 'new-pass-22');
    await u.click(screen.getByRole('button', { name: 'Change password' }));
    await waitFor(() => expect(screen.getByText(/password changed/i)).toBeInTheDocument());
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/backend/auth/me/password');
    expect(JSON.parse(init.body)).toEqual({
      currentPassword: 'old-pass-1',
      newPassword: 'new-pass-22',
    });
    expect(screen.getByLabelText('Current password')).toHaveValue('');
  });

  it('shows the server message when the current password is wrong', async () => {
    vi.stubGlobal('fetch', reply(400, { message: 'Your current password is not right' }));
    render(<ProfileView user={user} />);
    const u = userEvent.setup();
    await u.type(screen.getByLabelText('Current password'), 'wrong-pass-1');
    await u.type(screen.getByLabelText('New password'), 'new-pass-22');
    await u.type(screen.getByLabelText('Confirm new password'), 'new-pass-22');
    await u.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('Your current password is not right')).toBeInTheDocument();
  });

  it('saves a new name', async () => {
    const fetchMock = reply(200, { ...user, name: 'Owner Two', createdAt: user.createdAt });
    vi.stubGlobal('fetch', fetchMock);
    render(<ProfileView user={user} />);
    const u = userEvent.setup();
    const name = screen.getByLabelText('Name');
    await u.clear(name);
    await u.type(name, 'Owner Two');
    await u.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.getByText(/your name is updated/i)).toBeInTheDocument());
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({ name: 'Owner Two' });
  });
});
