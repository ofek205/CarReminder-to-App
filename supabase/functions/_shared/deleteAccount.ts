// Pure request handling for delete-account. No Deno globals, so vitest can
// run it with mocked clients.

type Err = { status?: number; code?: string; message?: string } | null;

// Minimal structural types keep this module independent of supabase-js.
// deno-lint-ignore no-explicit-any
type AnyClient = any;

export type DeleteAccountDeps = {
  cors: HeadersInit;
  createCaller: (authHeader: string) => AnyClient;
  createAdmin: () => AnyClient;
  report: (action: string, error: unknown, userId: string | null) => Promise<void> | void;
};

export function isUserNotFound(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as NonNullable<Err>;
  return e.code === 'user_not_found' || e.status === 404;
}

// Only used to deny access, after the Auth server has verified this token.
function isImpersonationToken(authHeader: string): boolean {
  try {
    const token = authHeader.replace(/^Bearer\s+/i, '');
    const part = token.split('.')[1];
    if (!part) return false;
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    return payload?.impersonated_by != null && payload.impersonated_by !== '';
  } catch {
    return false;
  }
}

export async function handleDeleteAccount(req: Request, deps: DeleteAccountDeps): Promise<Response> {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...(deps.cors as Record<string, string>), 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: deps.cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader) return json({ error: 'not_authenticated' }, 401);

  let userId: string | null = null;
  try {
    const asCaller = deps.createCaller(authHeader);
    const { data: caller, error: callerErr } = await asCaller.auth.getUser();
    userId = caller?.user?.id ?? null;
    if (callerErr || !userId) {
      // The previous attempt may have deleted the user while its response was
      // lost. Only the Auth server's own answer about this token can say so.
      // Return 401 either way; the client decides how to finish local cleanup.
      if (callerErr?.code === 'user_not_found') {
        return json({ error: 'not_authenticated', reason: 'user_not_found' }, 401);
      }
      return json({ error: 'not_authenticated' }, 401);
    }

    if (isImpersonationToken(authHeader)) {
      return json({ error: 'impersonation_not_allowed' }, 403);
    }

    const admin = deps.createAdmin();

    // The caller must have completed delete_my_account('account') first.
    // Any remaining membership or owned account means that did not happen
    // (or something recreated data), so refuse to delete the auth user.
    const [members, owned, tombstone] = await Promise.all([
      admin.from('account_members').select('user_id', { count: 'exact', head: true }).eq('user_id', userId),
      admin.from('accounts').select('id', { count: 'exact', head: true }).eq('owner_user_id', userId),
      admin.from('deleted_auth_users').select('user_id', { count: 'exact', head: true }).eq('user_id', userId),
    ]);

    for (const result of [members, owned, tombstone]) {
      if (result.error || typeof result.count !== 'number') {
        await deps.report('guard_failed', result.error || new Error('missing count'), userId);
        return json({ error: 'guard_failed' }, 500);
      }
    }

    if (members.count > 0 || owned.count > 0 || tombstone.count === 0) {
      return json({ error: 'data_not_deleted' }, 409);
    }

    let deleteErr: unknown = null;
    try {
      const result = await admin.auth.admin.deleteUser(userId, false); // hard delete
      deleteErr = result?.error ?? null;
    } catch (e) {
      deleteErr = e;
    }

    if (deleteErr && !isUserNotFound(deleteErr)) {
      await deps.report('auth_delete_failed', deleteErr, userId);
      return json({ error: 'auth_delete_failed' }, 500);
    }

    // Best effort: the auth user is gone, so the deletion itself succeeded.
    // A leftover tombstone is harmless because provisioning also checks
    // that the auth user exists.
    try {
      const { error: cleanupErr } = await admin.from('deleted_auth_users').delete().eq('user_id', userId);
      if (cleanupErr) await deps.report('tombstone_cleanup_failed', cleanupErr, null);
    } catch (e) {
      await deps.report('tombstone_cleanup_failed', e, null);
    }

    return json({ ok: true, auth_deleted: true });
  } catch (e) {
    try {
      await deps.report('unexpected', e, null);
    } catch {
      // Reporting must not change the response.
    }
    return json({ error: 'unexpected' }, 500);
  }
}
