import { afterEach, describe, expect, it, vi } from 'vitest';

import { MeldHttpError, MeldTransport } from '../../src/meld/transport.js';
import { Secret } from '../../src/secret.js';

const KEY = 'meld-test-key-not-a-real-credential';

const headersOf = async (call: Parameters<MeldTransport['send']>[2]): Promise<Record<string, string>> => {
  const fetchMock = vi.fn(async (_url: string | URL, _init?: RequestInit) => new Response('{}'));
  vi.stubGlobal('fetch', fetchMock);
  await new MeldTransport('https://api-sb.meld.io', new Secret(KEY), 1_000).send('GET', '/any', call);
  return fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>;
};

afterEach(() => vi.unstubAllGlobals());

describe('MeldTransport', () => {
  it('sends the version each call names', async () => {
    expect((await headersOf({ version: '2025-01-01' }))['Meld-Version']).toBe('2025-01-01');
    expect((await headersOf({ version: '2026-11-01' }))['Meld-Version']).toBe('2026-11-01');
  });

  it('sends the key unless the call is unauthenticated', async () => {
    expect((await headersOf({ version: 'v' })).authorization).toBe(`BASIC ${KEY}`);
    expect((await headersOf({ version: 'v', authed: false })).authorization).toBeUndefined();
  });

  const refusalOf = async (body: unknown): Promise<MeldHttpError> => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 400 })));
    const error: unknown = await new MeldTransport('https://api-sb.meld.io', new Secret(KEY), 1_000)
      .send('POST', '/any', { version: 'v', payload: {} })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(MeldHttpError);
    return error as MeldHttpError;
  };

  it("keeps Meld's errors array, as text, from a refusal", async () => {
    const error = await refusalOf({
      code: 'BAD_REQUEST',
      errors: ['[mode] is invalid', { field: 'targetServiceProviders', message: 'not enabled' }, { message: 'alone' }, 7, null, {}],
    });
    expect(error.errors).toEqual(['[mode] is invalid', 'targetServiceProviders: not enabled', 'alone', '(+3 not shown)']);
  });

  it('bounds the errors it keeps in number and length', async () => {
    const error = await refusalOf({ errors: ['x'.repeat(500), ...Array.from({ length: 20 }, (_, i) => `e${String(i)}`)] });
    expect(error.errors).toHaveLength(11);
    expect(error.errors[0]).toHaveLength(200);
    expect(error.errors[10]).toBe('(+11 not shown)');
  });

  it('keeps no errors when Meld sent none, or not as an array', async () => {
    expect((await refusalOf({ code: 'BAD_REQUEST' })).errors).toEqual([]);
    expect((await refusalOf({ errors: 'one string' })).errors).toEqual([]);
  });
});
