// ═══════════════════════════════════════════════════════════════════════════
// delete-account — hard-deletes the caller's Supabase Auth user.
//
// The delete screen calls this only in 'account' mode, after
// delete_my_account('account') and after the best-effort apple-revoke call.
// The user id always comes from the caller's verified JWT, never from the body.
//
// AUTH
//   Verify JWT: ON. Deploy without disabling gateway verification.
//
// SECRETS
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
//   are injected by the Edge Functions platform.
//
// RESPONSE
//   200  auth user deleted (or already absent).
//   401  not authenticated.
//   409  data_not_deleted — delete_my_account('account') has not completed.
//   5xx  deletion failed; the tombstone remains and the client may retry.
// ═══════════════════════════════════════════════════════════════════════════

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildCorsHeaders, CAPACITOR_ORIGINS } from '../_shared/cors.ts';
import { reportEdgeError } from '../_shared/reportEdgeError.ts';
import { handleDeleteAccount } from '../_shared/deleteAccount.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

serve((req) =>
  handleDeleteAccount(req, {
    cors: buildCorsHeaders(req, { extraOrigins: CAPACITOR_ORIGINS }),
    createCaller: (authHeader) =>
      createClient(SUPABASE_URL, ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false, autoRefreshToken: false },
      }),
    createAdmin: () =>
      createClient(SUPABASE_URL, SERVICE_ROLE, {
        auth: { persistSession: false, autoRefreshToken: false },
      }),
    report: (action, error, userId) =>
      reportEdgeError({
        fn: 'delete-account',
        action,
        error: error instanceof Error
          ? error
          : new Error((error as { message?: string })?.message || String(error)),
        severity: 'error',
        userId,
      }),
  })
);
