import { beforeEach, describe, it, expect } from 'vitest';
import { handleDeleteAccount } from './deleteAccount';

const UID = '11111111-1111-4111-8111-111111111111';

let counts: Record<string, number | null>;
let queryErrors: Record<string, unknown>;
let deleteError: unknown;
let cleanupError: unknown;
let authenticated: boolean;
let callerError: unknown;
let calls: string[];
let reports: string[];

beforeEach(() => {
  counts = { account_members: 0, accounts: 0, deleted_auth_users: 1 };
  queryErrors = {};
  deleteError = null;
  cleanupError = null;
  authenticated = true;
  callerError = null;
  calls = [];
  reports = [];
});

function call(method = 'POST', auth = true, token = 'token') {
  const headers: Record<string, string> = auth ? { Authorization: 'Bearer ' + token } : {};
  const req = new Request('https://example.test/delete-account', {
    method,
    headers,
    ...(method === 'POST' ? { body: JSON.stringify({ user_id: 'someone-else' }) } : {}),
  });
  return handleDeleteAccount(req, {
    cors: { 'Access-Control-Allow-Origin': 'capacitor://localhost' },
    createCaller: () => ({
      auth: {
        getUser: async () => ({
          data: { user: authenticated ? { id: UID } : null },
          error: callerError,
        }),
      },
    }),
    createAdmin: () => ({
      from: (table: string) => ({
        select: () => ({
          eq: async (column: string, value: string) => {
            calls.push('check:' + table + ':' + column + ':' + value);
            return { count: counts[table], error: queryErrors[table] || null };
          },
        }),
        delete: () => ({
          eq: async (column: string, value: string) => {
            calls.push('cleanup:' + table + ':' + column + ':' + value);
            return { error: cleanupError };
          },
        }),
      }),
      auth: {
        admin: {
          deleteUser: async (id: string, soft: boolean) => {
            calls.push('deleteUser:' + id + ':' + soft);
            if (deleteError instanceof Error) throw deleteError;
            return { error: deleteError };
          },
        },
      },
    }),
    report: (action) => { reports.push(action); },
  });
}

describe('delete-account edge function', () => {
  it('hard-deletes only the caller and then removes the tombstone', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, auth_deleted: true });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('capacitor://localhost');
    expect(calls).toEqual([
      'check:account_members:user_id:' + UID,
      'check:accounts:owner_user_id:' + UID,
      'check:deleted_auth_users:user_id:' + UID,
      'deleteUser:' + UID + ':false',
      'cleanup:deleted_auth_users:user_id:' + UID,
    ]);
  });

  it('handles preflight and rejects other methods', async () => {
    expect((await call('OPTIONS')).status).toBe(200);
    expect((await call('GET')).status).toBe(405);
    expect(calls).toEqual([]);
  });

  it('returns 401 without a valid caller', async () => {
    expect((await call('POST', false)).status).toBe(401);
    authenticated = false;
    expect((await call()).status).toBe(401);
    expect(calls).toEqual([]);
  });

  it('reports a previously deleted caller as 401 with a specific reason', async () => {
    authenticated = false;
    callerError = { code: 'user_not_found', status: 403 };
    const res = await call();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'not_authenticated', reason: 'user_not_found' });
    expect(calls).toEqual([]);
  });

  it.each([
    ['remaining membership', 'account_members', 1],
    ['remaining owned account', 'accounts', 1],
    ['no deletion tombstone', 'deleted_auth_users', 0],
  ])('returns 409 for %s', async (_label, table, count) => {
    counts[table as string] = count as number;
    const res = await call();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'data_not_deleted' });
    expect(calls.some((c) => c.startsWith('deleteUser'))).toBe(false);
  });

  it('fails closed when a guard query fails', async () => {
    queryErrors.accounts = { message: 'db down' };
    expect((await call()).status).toBe(500);
    queryErrors = {};
    counts.account_members = null;
    expect((await call()).status).toBe(500);
    expect(calls.some((c) => c.startsWith('deleteUser'))).toBe(false);
  });

  it('keeps the tombstone when auth deletion fails', async () => {
    deleteError = { status: 500, message: 'database error' };
    const res = await call();
    expect(res.status).toBe(500);
    expect(calls.some((c) => c.startsWith('cleanup'))).toBe(false);
    expect(reports).toContain('auth_delete_failed');
  });

  it('treats an already absent auth user as success', async () => {
    deleteError = { status: 404, code: 'user_not_found', message: 'User not found' };
    expect((await call()).status).toBe(200);
    expect(calls.some((c) => c.startsWith('cleanup'))).toBe(true);
  });

  it('still succeeds when tombstone cleanup fails', async () => {
    cleanupError = { message: 'cleanup failed' };
    expect((await call()).status).toBe(200);
    expect(reports).toContain('tombstone_cleanup_failed');
  });
  it('rejects impersonation tokens without deleting anything', async () => {
    const payload = Buffer.from(JSON.stringify({ sub: UID, impersonated_by: 'admin-id' })).toString('base64url');
    const res = await call('POST', true, 'header.' + payload + '.signature');
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'impersonation_not_allowed' });
    expect(calls).toEqual([]);
  });
});
