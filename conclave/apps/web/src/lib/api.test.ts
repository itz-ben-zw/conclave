import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiRequest } from './api';

describe('apiRequest', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses the versioned API path and includes session credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await apiRequest('/rooms');

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3001/api/v1/rooms',
      expect.objectContaining({
        credentials: 'include',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
        }),
      })
    );
  });

  it('preserves caller-provided headers', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await apiRequest('/rooms', {
      method: 'POST',
      headers: { 'X-Request-Id': 'test-request' },
      body: JSON.stringify({ title: 'Test' }),
    });

    const options = fetchMock.mock.calls[0][1];
    expect(options.headers).toMatchObject({
      'Content-Type': 'application/json',
      'X-Request-Id': 'test-request',
    });
  });
});
