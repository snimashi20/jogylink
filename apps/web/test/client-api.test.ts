import { afterEach, describe, expect, it, vi } from 'vitest';
import { callApi } from '../lib/client-api';

describe('callApi', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends Content-Type application/json on DELETE without a body so /backend CSRF check passes', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ deleted: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await callApi('DELETE', '/product-suppliers/123');

    expect(fetchMock).toHaveBeenCalledWith('/backend/product-suppliers/123', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: undefined,
    });
  });

  it('omits Content-Type on GET requests', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify([]), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await callApi('GET', '/suppliers');

    expect(fetchMock).toHaveBeenCalledWith('/backend/suppliers', {
      method: 'GET',
      headers: undefined,
      body: undefined,
    });
  });
});
