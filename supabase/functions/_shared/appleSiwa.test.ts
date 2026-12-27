/**
 * Sign in with Apple revoke helpers. The edge function cannot run locally
 * (no Deno, deploying is Ofek's), so JWT building and Apple request shaping
 * live here where vitest can reach them. fetch is a fake that records the
 * form body Apple would have received.
 */

import { describe, it, expect, vi } from 'vitest';
import {
  APPLE_AUD,
  APPLE_REVOKE_URL,
  APPLE_TOKEN_URL,
  CLIENT_SECRET_TTL_SEC,
  appleSubjectsFromUser,
  decodeJwtPayload,
  exchangeAndRevoke,
  makeAppleClientSecret,
  pickRevokeToken,
  readAppleSiwaConfig,
  revokeBody,
  tokenExchangeBody,
} from './appleSiwa';

function b64url(s: string | Uint8Array): string {
  const bytes = typeof s === 'string' ? new TextEncoder().encode(s) : s;
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

const PEM_LABEL = ['PRIVATE', 'KEY'].join(' ');

async function makeP8(): Promise<{ pem: string; publicKey: CryptoKey }> {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  ) as CryptoKeyPair;
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  let bin = '';
  for (const b of der) bin += String.fromCharCode(b);
  const body = btoa(bin).replace(/(.{64})/g, '$1\n');
  const pem = `-----BEGIN ${PEM_LABEL}-----\n${body}\n-----END ${PEM_LABEL}-----\n`;
  return { pem, publicKey: pair.publicKey };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
}

function unsignedJwt(payload: unknown): string {
  return `${b64url('{"alg":"ES256"}')}.${b64url(JSON.stringify(payload))}.c2ln`;
}

const ENV = {
  APPLE_TEAM_ID: 'TEAMID1234',
  APPLE_SIWA_KEY_ID: 'KEYID12345',
  APPLE_SIWA_PRIVATE_KEY: 'pem',
  APPLE_BUNDLE_ID: 'com.example.app',
};

describe('readAppleSiwaConfig', () => {
  it('reads every secret by env-var name and prefers the bundle id for native codes', () => {
    const cfg = readAppleSiwaConfig((k) => (ENV as Record<string, string>)[k]);
    expect(cfg).toMatchObject({
      teamId: 'TEAMID1234',
      keyId: 'KEYID12345',
      clientId: 'com.example.app',
      clientIdSource: 'APPLE_BUNDLE_ID',
    });
  });

  it('lets APPLE_SERVICES_ID override the bundle id without a code change', () => {
    const cfg = readAppleSiwaConfig((k) => ({
      ...ENV,
      APPLE_SERVICES_ID: 'com.example.app.signin',
    } as Record<string, string>)[k]);
    expect(cfg?.clientId).toBe('com.example.app.signin');
    expect(cfg?.clientIdSource).toBe('APPLE_SERVICES_ID');
  });

  it('fails closed when any required secret is missing, including the client id', () => {
    for (const drop of ['APPLE_TEAM_ID', 'APPLE_SIWA_KEY_ID', 'APPLE_SIWA_PRIVATE_KEY', 'APPLE_BUNDLE_ID']) {
      const partial = { ...ENV, [drop]: '' } as Record<string, string>;
      expect(readAppleSiwaConfig((k) => partial[k]), drop).toBeNull();
    }
  });
});

describe('makeAppleClientSecret', () => {
  it('carries the claims Apple requires for a SIWA client_secret', async () => {
    const { pem } = await makeP8();
    const jwt = await makeAppleClientSecret(
      {
        teamId: 'TEAMID1234',
        keyId: 'KEYID12345',
        privateKey: pem,
        clientId: 'com.example.app',
        clientIdSource: 'APPLE_BUNDLE_ID',
      },
      1_800_000_000,
    );
    const [h, p] = jwt.split('.');
    const header = JSON.parse(new TextDecoder().decode(fromB64url(h)));
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(p)));
    expect(header).toEqual({ alg: 'ES256', kid: 'KEYID12345', typ: 'JWT' });
    expect(claims).toMatchObject({
      iss: 'TEAMID1234',
      sub: 'com.example.app',
      aud: APPLE_AUD,
      iat: 1_800_000_000,
      exp: 1_800_000_000 + CLIENT_SECRET_TTL_SEC,
    });
    expect(claims.exp - claims.iat).toBeLessThanOrEqual(15777000);
  });

  it('produces a raw r||s signature that verifies against the key', async () => {
    const { pem, publicKey } = await makeP8();
    const jwt = await makeAppleClientSecret({
      teamId: 'T',
      keyId: 'K',
      privateKey: pem,
      clientId: 'com.example.app',
      clientIdSource: 'APPLE_BUNDLE_ID',
    });
    const [h, p, s] = jwt.split('.');
    const sig = fromB64url(s);
    expect(sig.length).toBe(64);
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      sig,
      new TextEncoder().encode(`${h}.${p}`),
    );
    expect(ok).toBe(true);
  });

  it('accepts a .p8 pasted with escaped newlines', async () => {
    const { pem } = await makeP8();
    await expect(
      makeAppleClientSecret({
        teamId: 'T',
        keyId: 'K',
        privateKey: pem.replace(/\n/g, '\\n'),
        clientId: 'com.example.app',
        clientIdSource: 'APPLE_BUNDLE_ID',
      }),
    ).resolves.toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
  });
});

describe('request shaping', () => {
  const cfg = {
    teamId: 'T',
    keyId: 'K',
    privateKey: 'pem',
    clientId: 'com.example.app',
    clientIdSource: 'APPLE_BUNDLE_ID' as const,
  };

  it('exchanges an authorization code as form-urlencoded and omits redirect_uri', () => {
    const body = new URLSearchParams(tokenExchangeBody(cfg, 'secret-jwt', 'auth-code'));
    expect(body.get('client_id')).toBe('com.example.app');
    expect(body.get('client_secret')).toBe('secret-jwt');
    expect(body.get('code')).toBe('auth-code');
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.has('redirect_uri')).toBe(false);
  });

  it('prefers the refresh token and names the matching hint', () => {
    expect(pickRevokeToken({ refresh_token: 'r', access_token: 'a' }))
      .toEqual({ token: 'r', hint: 'refresh_token' });
    expect(pickRevokeToken({ access_token: 'a' }))
      .toEqual({ token: 'a', hint: 'access_token' });
    expect(pickRevokeToken({})).toBeNull();
  });

  it('revokes with the hint that matches the token type', () => {
    const body = new URLSearchParams(revokeBody(cfg, 'secret-jwt', 'r', 'refresh_token'));
    expect(body.get('token')).toBe('r');
    expect(body.get('token_type_hint')).toBe('refresh_token');
    expect(body.get('client_id')).toBe('com.example.app');
  });
});

describe('appleSubjectsFromUser', () => {
  it('collects Apple subject ids and ignores other providers', () => {
    expect(appleSubjectsFromUser({
      identities: [
        { provider: 'email', id: 'email-id' },
        { provider: 'apple', id: 'apple-sub', identity_data: { sub: 'apple-sub' } },
      ],
    })).toEqual(['apple-sub']);
  });

  it('ignores user-writable user_metadata even when it claims an Apple subject', () => {
    expect(appleSubjectsFromUser({
      identities: [],
      app_metadata: { provider: 'apple', providers: ['apple'] },
      user_metadata: { sub: '001234.meta', provider_id: '001234.meta' },
    } as Parameters<typeof appleSubjectsFromUser>[0])).toEqual([]);
  });

  it('does not let user_metadata override or supplement the Apple identity subject', () => {
    expect(appleSubjectsFromUser({
      identities: [{
        provider: 'apple',
        identity_data: { sub: '001234.real' },
      }],
      user_metadata: { sub: '001234.forged', provider_id: '001234.forged' },
    } as Parameters<typeof appleSubjectsFromUser>[0])).toEqual(['001234.real']);
  });

  it('reads the Apple sub from identity_data and ignores UUID identity ids', () => {
    expect(appleSubjectsFromUser({
      identities: [{
        provider: 'apple',
        id: '11111111-1111-1111-1111-111111111111',
        user_id: '11111111-1111-1111-1111-111111111111',
        identity_data: { sub: '001234.abc', provider_id: '001234.abc' },
      }],
    })).toEqual(['001234.abc']);
  });
});

describe('decodeJwtPayload', () => {
  it('reads the middle segment', () => {
    expect(decodeJwtPayload(unsignedJwt({ sub: 'abc' }))).toEqual({ sub: 'abc' });
  });
});

describe('exchangeAndRevoke', () => {
  async function cfgWithKey() {
    const { pem } = await makeP8();
    return {
      teamId: 'TEAMID1234',
      keyId: 'KEYID12345',
      privateKey: pem,
      clientId: 'com.example.app',
      clientIdSource: 'APPLE_BUNDLE_ID' as const,
    };
  }

  it('exchanges the code, binds the Apple sub, then revokes the refresh token', async () => {
    const cfg = await cfgWithKey();
    const fetchFn = vi.fn(async (url: string, init?: { body?: string }) => {
      if (url === APPLE_TOKEN_URL) {
        const body = new URLSearchParams(init?.body || '');
        expect(body.get('grant_type')).toBe('authorization_code');
        expect(body.get('code')).toBe('fresh-code');
        expect(body.has('redirect_uri')).toBe(false);
        return jsonResponse(200, {
          refresh_token: 'refresh-1',
          access_token: 'access-1',
          id_token: unsignedJwt({ sub: 'apple-sub' }),
        });
      }
      if (url === APPLE_REVOKE_URL) {
        const body = new URLSearchParams(init?.body || '');
        expect(body.get('token')).toBe('refresh-1');
        expect(body.get('token_type_hint')).toBe('refresh_token');
        return new Response('', { status: 200 });
      }
      throw new Error(`unexpected url ${url}`);
    });

    const result = await exchangeAndRevoke({
      cfg,
      authorizationCode: 'fresh-code',
      appleSubjects: ['apple-sub'],
      fetchFn,
    });
    expect(result).toEqual({ ok: true, tokenType: 'refresh_token' });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('falls back to the access token when Apple returns no refresh token', async () => {
    const cfg = await cfgWithKey();
    const fetchFn = vi.fn(async (url: string, init?: { body?: string }) => {
      if (url === APPLE_TOKEN_URL) {
        return jsonResponse(200, {
          access_token: 'access-only',
          id_token: unsignedJwt({ sub: 'apple-sub' }),
        });
      }
      const body = new URLSearchParams(init?.body || '');
      expect(body.get('token')).toBe('access-only');
      expect(body.get('token_type_hint')).toBe('access_token');
      return new Response('', { status: 200 });
    });

    await expect(exchangeAndRevoke({
      cfg,
      authorizationCode: 'fresh-code',
      appleSubjects: ['apple-sub'],
      fetchFn,
    })).resolves.toEqual({ ok: true, tokenType: 'access_token' });
  });

  it('refuses to revoke when the Apple subject is not the signed-in user', async () => {
    const cfg = await cfgWithKey();
    const fetchFn = vi.fn(async (url: string) => {
      if (url === APPLE_TOKEN_URL) {
        return jsonResponse(200, {
          refresh_token: 'refresh-1',
          id_token: unsignedJwt({ sub: 'someone-else' }),
        });
      }
      throw new Error('revoke must not run for a mismatched subject');
    });

    const result = await exchangeAndRevoke({
      cfg,
      authorizationCode: 'stolen-code',
      appleSubjects: ['apple-sub'],
      fetchFn,
    });
    expect(result).toMatchObject({ ok: false, status: 403, error: 'token_mismatch' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('fails fast for a caller with no Apple identity, without signing or calling Apple', async () => {
    const cfg = await cfgWithKey();
    const fetchFn = vi.fn(async () => {
      throw new Error('Apple must not be called without an Apple identity');
    });
    const result = await exchangeAndRevoke({
      cfg,
      authorizationCode: 'fresh-code',
      appleSubjects: [],
      fetchFn,
    });
    expect(result).toMatchObject({ ok: false, status: 403, error: 'not_apple_user' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('passes an abort signal to both Apple requests', async () => {
    const cfg = await cfgWithKey();
    const fetchFn = vi.fn(async (url: string, init?: { signal?: AbortSignal }) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      if (url === APPLE_TOKEN_URL) {
        return jsonResponse(200, {
          refresh_token: 'refresh-1',
          id_token: unsignedJwt({ sub: 'apple-sub' }),
        });
      }
      return new Response('', { status: 200 });
    });
    await expect(exchangeAndRevoke({
      cfg,
      authorizationCode: 'fresh-code',
      appleSubjects: ['apple-sub'],
      fetchFn,
    })).resolves.toEqual({ ok: true, tokenType: 'refresh_token' });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('surfaces Apple token-exchange failures without calling revoke', async () => {
    const cfg = await cfgWithKey();
    const fetchFn = vi.fn(async () => jsonResponse(400, { error: 'invalid_grant' }));
    const result = await exchangeAndRevoke({
      cfg,
      authorizationCode: 'expired',
      appleSubjects: ['apple-sub'],
      fetchFn,
    });
    expect(result).toMatchObject({
      ok: false,
      status: 502,
      error: 'token_exchange_failed',
      apple: 'invalid_grant',
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
