import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { API_URL, SESSION_COOKIE } from './config';

/**
 * GET from the API as the signed-in user (server side only). A missing or rejected login sends
 * the person to the sign-in page; anything else is a real error for the error boundary.
 */
/** POST with an empty JSON body. Used when a page must run a safe, repeatable job before it reads. */
export async function apiPost(path: string): Promise<void> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) redirect('/login');

  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
    cache: 'no-store',
  });
  if (res.status === 401) redirect('/login');
  if (!res.ok) throw new Error(`The API answered ${res.status} for ${path}`);
}

export async function apiGet<T>(path: string, parse: (value: unknown) => T): Promise<T> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) redirect('/login');

  const res = await fetch(`${API_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (res.status === 401) redirect('/login');
  if (!res.ok) throw new Error(`The API answered ${res.status} for ${path}`);
  return parse(await res.json());
}

/**
 * The same, but a 404 comes back as null instead of throwing, so a detail page can answer with
 * Next's notFound() screen. A record that does not exist is not a server fault: the owner has
 * most likely followed an old link or edited the address.
 */
export async function apiGetOrNull<T>(
  path: string,
  parse: (value: unknown) => T,
): Promise<T | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) redirect('/login');

  const res = await fetch(`${API_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (res.status === 401) redirect('/login');
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`The API answered ${res.status} for ${path}`);
  return parse(await res.json());
}
