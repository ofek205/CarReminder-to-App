// ═══════════════════════════════════════════════════════════════════════════
// apple-revoke — revokes a user's Sign in with Apple tokens on account delete.
//
// WHY THIS EXISTS
//   App Store Guideline 5.1.1(v) requires that an app offering Sign in with
//   Apple call Apple's REST API to revoke user tokens when the account is
//   deleted.
//
// WHY IT TAKES A CODE INSTEAD OF READING A STORED TOKEN
//   Login keeps only the identityToken and discards authorizationCode.
//   Rather than persist an Apple refresh token, the delete flow
//   re-authenticates against Apple and passes a FRESH authorizationCode.
//   Apple permits re-authentication in a delete flow. Codes expire in
//   five minutes, so the client must send the code promptly.
//
// FLOW
//   1. Verify the caller is a signed-in user (JWT).
//   2. Mint a client_secret — a short-lived ES256 JWT signed with the
//      Sign in with Apple key (.p8).
//   3. POST /auth/token   → exchange authorizationCode for tokens.
//   4. Bind the Apple id_token `sub` to the caller's Apple identity.
//   5. POST /auth/revoke  → revoke refresh_token (access_token fallback).
//
// AUTH
//   Verify JWT: ON. Only a signed-in user can call this, and the function
//   also checks that the Apple subject belongs to that user. Deploy with
//   gateway JWT verification enabled.
//
// RESPONSE CONTRACT
//   200            revoked.
//   4xx / 5xx      NOT revoked. The client treats the call as best-effort
//                  and never blocks deletion on it.
//
// SECRETS (Supabase → Edge Functions → Secrets; NOT Auth → Providers → Apple)
//   APPLE_SIWA_PRIVATE_KEY   full .p8 contents, PEM header/footer included
//   APPLE_SIWA_KEY_ID        10-character Key ID of that .p8
//   APPLE_TEAM_ID            10-character Team ID
//   APPLE_BUNDLE_ID          iOS bundle ID. Native codes are issued for this.
//   APPLE_CLIENT_ID          optional explicit client id
//   APPLE_SERVICES_ID        optional override if the code was issued for
//                            the Services ID instead of the bundle ID
//
// 🔴 client_id MUST MATCH THE CLIENT THE CODE WAS ISSUED FOR
//   Native iOS sheet → bundle ID.
//   Web / Services ID flow → Services ID.
//   A mismatch returns invalid_client or invalid_grant, which reads like a
//   broken signature. APPLE_SERVICES_ID is the escape hatch; no redeploy
//   of logic is required to switch.
//
// Native iOS authorization does not send redirect_uri, so token exchange
// omits it. See _shared/appleSiwa.ts.
// ═══════════════════════════════════════════════════════════════════════════

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildCorsHeaders, CAPACITOR_ORIGINS } from '../_shared/cors.ts';
import { reportEdgeError } from '../_shared/reportEdgeError.ts';
import {
  appleSubjectsFromUser,
  exchangeAndRevoke,
  readAppleSiwaConfig,
} from '../_shared/appleSiwa.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;

serve(async (req) => {
  // The iOS app origin is capacitor://localhost, which the default
  // browser allow-list does not include. Account deletion on iOS is
  // the only caller that can produce an authorizationCode.
  const cors = buildCorsHeaders(req, { extraOrigins: CAPACITOR_ORIGINS });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader) return json({ error: 'not_authenticated' }, 401);

  const asCaller = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: caller, error: callerErr } = await asCaller.auth.getUser();
  const userId = caller?.user?.id ?? null;
  if (callerErr || !userId) return json({ error: 'not_authenticated' }, 401);

  let authorizationCode = '';
  try {
    const body = await req.json();
    authorizationCode = String(body?.authorizationCode || '').trim();
  } catch {
    return json({ error: 'invalid_body' }, 400);
  }
  if (!authorizationCode) return json({ error: 'missing_authorization_code' }, 400);

  const cfg = readAppleSiwaConfig((k) => Deno.env.get(k));
  if (!cfg) {
    await reportEdgeError({
      fn: 'apple-revoke',
      action: 'missing_secrets',
      error: new Error('APPLE_SIWA_PRIVATE_KEY / APPLE_SIWA_KEY_ID / APPLE_TEAM_ID / client id not all set'),
      severity: 'error',
      userId,
    });
    return json({ error: 'not_configured' }, 500);
  }

  try {
    const outcome = await exchangeAndRevoke({
      cfg,
      authorizationCode,
      appleSubjects: appleSubjectsFromUser(caller.user),
    });

    if (!outcome.ok) {
      await reportEdgeError({
        fn: 'apple-revoke',
        action: outcome.action,
        error: new Error(`apple-revoke ${outcome.error}${outcome.apple ? `: ${outcome.apple}` : ''}`),
        severity: 'error',
        userId,
        extra: outcome.extra ?? null,
      });
      return json(
        { error: outcome.error, apple: outcome.apple ?? null },
        outcome.status,
      );
    }

    return json({ revoked: true, token_type: outcome.tokenType });
  } catch (e) {
    await reportEdgeError({
      fn: 'apple-revoke',
      action: 'unexpected',
      error: e,
      severity: 'error',
      userId,
    });
    return json({ error: 'unexpected' }, 500);
  }
});
