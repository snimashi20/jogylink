import 'server-only';
import { API_URL } from './config';

export type PublicResult<T> = { kind: 'ok'; data: T } | { kind: 'not-found' };

/**
 * GET a PUBLIC API route from the server (website pages for customers, no login).
 * 404 is returned as "not-found" so the page can explain it. Anything else unexpected, a 400
 * included (that means the request itself was wrong), is thrown for the page's error.tsx.
 * Never sends a login token.
 *
 * `revalidateSeconds` lets a page reuse the answer for that long (the catalogue: 60 s, matching
 * the API's Cache-Control). Without it nothing is cached, which is right for a tracking page.
 */
export async function publicGet<T>(
  path: string,
  parse: (value: unknown) => T,
  options: { revalidateSeconds?: number } = {},
): Promise<PublicResult<T>> {
  const res = await fetch(
    `${API_URL}${path}`,
    options.revalidateSeconds !== undefined
      ? { next: { revalidate: options.revalidateSeconds } }
      : { cache: 'no-store' },
  );
  if (res.status === 404) return { kind: 'not-found' };
  if (!res.ok) throw new Error(`The API answered ${res.status} for ${path}`);
  return { kind: 'ok', data: parse(await res.json()) };
}

export type PublicPostResult =
  { ok: true; status: number; body: unknown } | { ok: false; status: number; body: unknown };

/** POST JSON to a PUBLIC API route from the server (checkout). Never sends a login token. */
export async function publicPost(path: string, body: unknown): Promise<PublicPostResult> {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  const data: unknown = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body: data };
}
