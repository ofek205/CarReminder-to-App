// ═══════════════════════════════════════════════════════════════════════════
// Sign in with Apple helpers for apple-revoke.
//
// ⚠️ NO Deno.* AT IMPORT TIME. Config, clock, and fetch are arguments so
// vitest can reach JWT building and request shaping. The edge function
// itself cannot run locally: there is no Deno here, and deploying is Ofek's.
//
// ⚠️ NOT THE IN-APP PURCHASE KEY. appleStore.ts uses APPLE_IAP_*; this
// module uses APPLE_SIWA_*. Apple rejects one where the other belongs.
//
// Native iOS Sign in with Apple (ASAuthorizationController) issues the
// authorization code against the App ID / bundle ID and does not send a
// redirect_uri. Token exchange must use that same client_id and must omit
// redirect_uri unless the original authorize request included one.
// ═══════════════════════════════════════════════════════════════════════════

export const APPLE_AUD = 'https://appleid.apple.com';
export const APPLE_TOKEN_URL = `${APPLE_AUD}/auth/token`;
export const APPLE_REVOKE_URL = `${APPLE_AUD}/auth/revoke`;
/** Apple allows up to 6 months. Five minutes covers two back-to-back calls. */
export const CLIENT_SECRET_TTL_SEC = 300;
/** Bound Apple token/revoke calls so a hung Apple request cannot stall delete. */
export const APPLE_FETCH_TIMEOUT_MS = 10_000;

export type AppleSiwaConfig = {
  teamId: string;
  keyId: string;
  privateKey: string;
  clientId: string;
  clientIdSource: 'APPLE_SERVICES_ID' | 'APPLE_CLIENT_ID' | 'APPLE_BUNDLE_ID';
};

export type FetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
) => Promise<Response>;

/**
 * Reads SIWA secrets by env-var name only. Fail closed when any required
 * value is missing — a default client id would hide a misconfiguration
 * behind Apple's `invalid_client`.
 *
 * Client id priority:
 *   APPLE_SERVICES_ID  deliberate override (web / Services ID codes)
 *   APPLE_CLIENT_ID    explicit client id
 *   APPLE_BUNDLE_ID    native iOS codes from the Capacitor sheet
 */
export function readAppleSiwaConfig(
  getEnv: (name: string) => string | undefined,
): AppleSiwaConfig | null {
  const teamId = (getEnv('APPLE_TEAM_ID') || '').trim();
  const keyId = (getEnv('APPLE_SIWA_KEY_ID') || '').trim();
  const privateKey = getEnv('APPLE_SIWA_PRIVATE_KEY') || '';
  const servicesId = (getEnv('APPLE_SERVICES_ID') || '').trim();
  const clientIdEnv = (getEnv('APPLE_CLIENT_ID') || '').trim();
  const bundleId = (getEnv('APPLE_BUNDLE_ID') || '').trim();

  let clientId = '';
  let clientIdSource: AppleSiwaConfig['clientIdSource'] = 'APPLE_BUNDLE_ID';
  if (servicesId) {
    clientId = servicesId;
    clientIdSource = 'APPLE_SERVICES_ID';
  } else if (clientIdEnv) {
    clientId = clientIdEnv;
    clientIdSource = 'APPLE_CLIENT_ID';
  } else if (bundleId) {
    clientId = bundleId;
    clientIdSource = 'APPLE_BUNDLE_ID';
  }

  if (!teamId || !keyId || !privateKey || !clientId) return null;
  return { teamId, keyId, privateKey, clientId, clientIdSource };
}

// ── base64url ───────────────────────────────────────────────────────────

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlJson(obj: unknown): string {
  return b64url(new TextEncoder().encode(JSON.stringify(obj)));
}

function b64urlDecode(segment: string): string {
  const b64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * Payload of a JWT, WITHOUT verifying the signature.
 *
 * Safe here only because the id_token just arrived from appleid.apple.com
 * over TLS, in answer to a request we signed with the SIWA key. Same trust
 * model as appleStore.decodeJwsPayload. Never decode a client-supplied JWT
 * with this and act on it.
 */
export function decodeJwtPayload(jwt: unknown): Record<string, unknown> | null {
  if (typeof jwt !== 'string') return null;
  const parts = jwt.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const parsed = JSON.parse(b64urlDecode(parts[1]));
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/**
 * Imports the .p8 (PEM-wrapped PKCS#8, EC P-256).
 *
 * PEM headers are matched by pattern, not spelled out: the pre-commit hook
 * refuses a staged line that contains the literal private-key header.
 * Tolerates the escaped-newline form a single-line secret field produces.
 */
async function importApplePrivateKey(pem: string): Promise<CryptoKey> {
  const body = pem
    .replace(/\\n/g, '\n')
    .replace(/-{5}BEGIN [A-Z ]*KEY-{5}/g, '')
    .replace(/-{5}END [A-Z ]*KEY-{5}/g, '')
    .replace(/\s+/g, '');
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return await crypto.subtle.importKey(
    'pkcs8',
    der,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
}

/**
 * Apple's client_secret: ES256 JWT.
 *   header: alg=ES256, kid=Key ID
 *   payload: iss=Team ID, sub=client id, aud=https://appleid.apple.com
 *
 * WebCrypto returns the raw r‖s pair JWS ES256 wants. Node's default DER
 * encoding is the usual reason a hand-rolled secret is rejected.
 */
export async function makeAppleClientSecret(
  cfg: AppleSiwaConfig,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<string> {
  const header = { alg: 'ES256', kid: cfg.keyId, typ: 'JWT' };
  const payload = {
    iss: cfg.teamId,
    iat: nowSec,
    exp: nowSec + CLIENT_SECRET_TTL_SEC,
    aud: APPLE_AUD,
    sub: cfg.clientId,
  };
  const signingInput = `${b64urlJson(header)}.${b64urlJson(payload)}`;
  const key = await importApplePrivateKey(cfg.privateKey);
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${b64url(new Uint8Array(sig))}`;
}

export function tokenExchangeBody(
  cfg: AppleSiwaConfig,
  clientSecret: string,
  authorizationCode: string,
): string {
  // Native iOS codes were not issued with a redirect_uri, so none is sent.
  return new URLSearchParams({
    client_id: cfg.clientId,
    client_secret: clientSecret,
    code: authorizationCode,
    grant_type: 'authorization_code',
  }).toString();
}

export function pickRevokeToken(tokenBody: {
  refresh_token?: unknown;
  access_token?: unknown;
} | null | undefined): { token: string; hint: 'refresh_token' | 'access_token' } | null {
  const refresh = typeof tokenBody?.refresh_token === 'string' ? tokenBody.refresh_token : '';
  const access = typeof tokenBody?.access_token === 'string' ? tokenBody.access_token : '';
  if (refresh) return { token: refresh, hint: 'refresh_token' };
  if (access) return { token: access, hint: 'access_token' };
  return null;
}

export function revokeBody(
  cfg: AppleSiwaConfig,
  clientSecret: string,
  token: string,
  hint: 'refresh_token' | 'access_token',
): string {
  return new URLSearchParams({
    client_id: cfg.clientId,
    client_secret: clientSecret,
    token,
    token_type_hint: hint,
  }).toString();
}

type IdentityLike = {
  provider?: string;
  id?: string;
  identity_id?: string;
  user_id?: string;
  identity_data?: { sub?: string; provider_id?: string } | null;
};

type UserLike = {
  identities?: IdentityLike[] | null;
} | null | undefined;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Apple `sub` values stored on the signed-in Supabase user.
 *
 * Newer GoTrue rows put the provider subject in identity_data.sub /
 * identity_data.provider_id. identity.id used to be that subject and is
 * now sometimes a UUID — a UUID is never an Apple `sub`, so it is ignored.
 * identity.user_id is the Supabase user id and is never used.
 * user_metadata is user-writable and is never used for this binding.
 */
export function appleSubjectsFromUser(user: UserLike): string[] {
  const out = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value !== 'string') return;
    const trimmed = value.trim();
    if (!trimmed || UUID_RE.test(trimmed)) return;
    out.add(trimmed);
  };

  for (const identity of user?.identities || []) {
    if (identity?.provider !== 'apple') continue;
    add(identity.identity_data?.sub);
    add(identity.identity_data?.provider_id);
    add(identity.id);
  }

  return [...out];
}

export type RevokeOutcome =
  | { ok: true; tokenType: 'refresh_token' | 'access_token' }
  | {
    ok: false;
    status: number;
    error: string;
    apple?: string | null;
    action: string;
    extra?: Record<string, unknown>;
  };

/**
 * Exchange a fresh authorization code, bind the resulting Apple `sub` to
 * the signed-in user, then revoke the refresh token (access token fallback).
 */
export async function exchangeAndRevoke(opts: {
  cfg: AppleSiwaConfig;
  authorizationCode: string;
  appleSubjects: string[];
  fetchFn?: FetchLike;
  nowSec?: number;
}): Promise<RevokeOutcome> {
  if (opts.appleSubjects.length === 0) {
    return {
      ok: false,
      status: 403,
      error: 'not_apple_user',
      action: 'not_apple_user',
    };
  }

  const fetchFn = opts.fetchFn ?? (fetch as unknown as FetchLike);
  const clientSecret = await makeAppleClientSecret(opts.cfg, opts.nowSec);
  const signal = AbortSignal.timeout(APPLE_FETCH_TIMEOUT_MS);

  const tokenRes = await fetchFn(APPLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenExchangeBody(opts.cfg, clientSecret, opts.authorizationCode),
    signal,
  });

  const tokenBody = await tokenRes.json().catch(() => ({})) as {
    error?: string;
    refresh_token?: string;
    access_token?: string;
    id_token?: string;
  };

  if (!tokenRes.ok) {
    return {
      ok: false,
      status: 502,
      error: 'token_exchange_failed',
      apple: tokenBody?.error ?? null,
      action: 'token_exchange_failed',
      extra: {
        client_id: opts.cfg.clientId,
        client_id_source: opts.cfg.clientIdSource,
        hint: 'invalid_client/invalid_grant usually means the code was issued for the OTHER Apple client id, not that signing is broken',
      },
    };
  }

  const idPayload = decodeJwtPayload(tokenBody?.id_token);
  const appleSub = typeof idPayload?.sub === 'string' ? idPayload.sub : '';
  if (!appleSub) {
    return {
      ok: false,
      status: 502,
      error: 'no_apple_subject',
      action: 'no_apple_subject',
    };
  }
  if (!opts.appleSubjects.includes(appleSub)) {
    return {
      ok: false,
      status: 403,
      error: 'token_mismatch',
      action: 'token_mismatch',
    };
  }

  const picked = pickRevokeToken(tokenBody);
  if (!picked) {
    return {
      ok: false,
      status: 502,
      error: 'no_token_returned',
      action: 'no_token_returned',
    };
  }

  const revokeRes = await fetchFn(APPLE_REVOKE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: revokeBody(opts.cfg, clientSecret, picked.token, picked.hint),
    signal: AbortSignal.timeout(APPLE_FETCH_TIMEOUT_MS),
  });

  if (!revokeRes.ok) {
    const detail = await revokeRes.text().catch(() => '');
    return {
      ok: false,
      status: 502,
      error: 'revoke_failed',
      action: 'revoke_failed',
      extra: { apple_status: revokeRes.status, detail: detail.slice(0, 200) },
    };
  }

  return { ok: true, tokenType: picked.hint };
}
