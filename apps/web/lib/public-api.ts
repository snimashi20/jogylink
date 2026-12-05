import 'server-only';
import { API_URL } from './config';

export type PublicResult<T> = { kind: 'ok'; data: T } | { kind: 'not-found' };

/**
 * GET a PUBLIC API route from the server (website pages for customers, no login).
 * 404 is returned as "not-found" so the page can explain it; anything else unexpected is a real
 * error for the error boundary. Never sends a login token.
 */
export async function publicGet<T>(
  path: string,
  parse: (value: unknown) => T,
): Promise<PublicResult<T>> {
  const res = await fetch(`${API_URL}${path}`, { cache: 'no-store' });
  if (res.status === 404 || res.status === 400) return { kind: 'not-found' };
  if (!res.ok) throw new Error(`The API answered ${res.status} for ${path}`);
  return { kind: 'ok', data: parse(await res.json()) };
}
