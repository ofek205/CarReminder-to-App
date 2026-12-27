import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';

// The repo has no DOM test environment. Drive the real page through a minimal
// hooks harness and inspect the element tree it returns.
const h = vi.hoisted(() => ({
  slots: [],
  cursor: 0,
  effects: [],
  calls: [],
  user: null,
  ios: false,
  impersonating: false,
  failures: {},
}));

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal();
  const useState = (initial) => {
    const i = h.cursor++;
    if (!(i in h.slots)) h.slots[i] = typeof initial === 'function' ? initial() : initial;
    const set = (value) => {
      h.slots[i] = typeof value === 'function' ? value(h.slots[i]) : value;
    };
    return [h.slots[i], set];
  };
  const useRef = (initial) => {
    const i = h.cursor++;
    if (!(i in h.slots)) h.slots[i] = { current: initial };
    return h.slots[i];
  };
  const useEffect = (fn, deps) => {
    const i = h.cursor++;
    const prev = h.slots[i];
    if (!prev || deps.some((d, j) => !Object.is(d, prev[j]))) {
      h.slots[i] = deps;
      h.effects.push(fn);
    }
  };
  const mocked = { ...actual, useState, useRef, useEffect };
  return { ...mocked, default: { ...(actual.default || actual), ...mocked } };
});

vi.mock('@/lib/supabase', () => ({
  isImpersonating: () => h.impersonating,
  supabase: {
    rpc: async (name, args) => {
      h.calls.push(name + ':' + args.mode);
      return { data: { ok: true }, error: h.failures[name] || null };
    },
    functions: {
      invoke: async (name) => {
        h.calls.push(name);
        const failure = h.failures[name];
        if (failure) {
          if (Array.isArray(failure)) {
            const next = failure.shift();
            if (next instanceof Error && next.throwIt) throw next;
            if (next) return { data: null, error: next };
          } else {
            return { data: null, error: failure };
          }
        }
        return { data: { ok: true }, error: null };
      },
    },
    auth: {
      signInWithPassword: async () => {
        h.calls.push('reauth');
        return { error: null };
      },
      signInWithIdToken: async () => {
        h.calls.push('reauth');
        return { error: null };
      },
      signOut: async () => {
        h.calls.push('signOut');
        return { error: null };
      },
    },
  },
}));

vi.mock('@/lib/dal', async () => {
  await import('@/lib/dal/commands/account');
  const { runCommand } = await import('@/lib/dal/run');
  return { dal: { run: runCommand } };
});
vi.mock('@/lib/query-persister', () => ({
  clearPersistedCache: async () => { h.calls.push('clearCache'); },
}));
vi.mock('../components/shared/GuestContext', () => ({
  useAuth: () => ({ isAuthenticated: true, user: h.user, isGuest: false }),
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('@/utils', () => ({ createPageUrl: (p) => '/' + p }));
vi.mock('@/lib/designTokens', () => ({ C: {} }));
vi.mock('@/lib/capacitor', () => ({
  get isIOS() { return h.ios; },
}));
vi.mock('@capacitor-community/apple-sign-in', () => ({
  SignInWithApple: {
    authorize: async () => ({ response: { identityToken: 'id-token', authorizationCode: 'apple-code' } }),
  },
}));
vi.mock('@/lib/crashReporter', () => ({ reportError: () => {} }));
vi.mock('@/lib/featureFlags', () => ({ useFeatureFlag: () => ({ enabled: true }) }));

import DeleteAccount from './DeleteAccount';
import { AUTH_DELETE_FAILED_MESSAGE, clearPendingAccountDeletion, readPendingAccountDeletion } from '@/lib/pendingAccountDeletion';

let tree;
function render() {
  // Effects may schedule state updates; render until stable.
  for (let n = 0; n < 5; n++) {
    h.cursor = 0;
    tree = DeleteAccount();
    const effects = h.effects.splice(0);
    if (!effects.length) break;
    effects.forEach((fn) => fn());
  }
  return tree;
}

function walk(node, out = []) {
  if (node == null || typeof node === 'boolean') return out;
  if (Array.isArray(node)) {
    node.forEach((n) => walk(n, out));
    return out;
  }
  if (typeof node === 'object') {
    out.push(node);
    walk(node.props?.children, out);
  }
  return out;
}

function text(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(text).join('');
  if (typeof node === 'object') return text(node.props?.children);
  return String(node);
}

async function click(label) {
  render();
  const button = walk(tree).find((n) => n.type === 'button' && text(n).includes(label));
  if (!button) throw new Error('Button not found: ' + label + '\n' + text(tree));
  await button.props.onClick();
  render();
}

async function start(mode = 'account') {
  await click(mode === 'account' ? 'מחק את החשבון לצמיתות' : 'מחק את הנתונים שלי');
  if (h.ios) {
    await click(mode === 'account' ? 'הזדהה עם Apple ומחק את החשבון' : 'הזדהה עם Apple ומחק את הנתונים');
    return;
  }
  const input = walk(tree).find((n) => n.type === 'input' && n.props.type === 'password');
  input.props.onChange({ target: { value: 'secret' } });
  await click(mode === 'account' ? 'מחק חשבון לצמיתות' : 'מחק את כל הנתונים');
}

function mount() {
  h.slots = [];
  h.effects = [];
  render();
}

beforeEach(() => {
  const store = new Map([['sb-test-auth-token', 'session'], ['cache', 'x']]);
  vi.stubGlobal('localStorage', {
    get length() { return store.size; },
    key: (i) => [...store.keys()][i] ?? null,
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => { h.calls.push('localStorage.clear'); store.clear(); },
  });
  vi.stubGlobal('navigator', { onLine: true });
  h.calls = [];
  h.failures = {};
  h.ios = false;
  h.impersonating = false;
  h.user = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'a@example.com',
    app_metadata: { provider: 'email', providers: ['email'] },
    identities: [{ provider: 'email' }],
  };
  mount();
});

afterEach(() => {
  if (h.user) clearPendingAccountDeletion(h.user.id);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});


describe('DeleteAccount', () => {
  it('deletes data, revokes Apple, deletes the auth user, then clears local state and signs out', async () => {
    h.ios = true;
    h.user = {
      ...h.user,
      app_metadata: { provider: 'apple', providers: ['apple'] },
      identities: [{ provider: 'apple' }],
    };
    mount();
    await start('account');
    expect(h.calls).toEqual([
      'reauth',
      'delete_my_account:account',
      'apple-revoke',
      'delete-account',
      'clearCache',
      'localStorage.clear',
      'signOut',
    ]);
    expect(text(tree)).toContain('החשבון נמחק');
  });

  it('deletes the auth user for a password account without calling apple-revoke', async () => {
    await start('account');
    expect(h.calls).toEqual([
      'reauth', 'delete_my_account:account', 'delete-account',
      'clearCache', 'localStorage.clear', 'signOut',
    ]);
  });

  it('data mode keeps the auth user and the session', async () => {
    h.ios = true;
    h.user = {
      ...h.user,
      app_metadata: { provider: 'apple', providers: ['apple'] },
      identities: [{ provider: 'apple' }],
    };
    mount();
    await start('data');
    expect(h.calls).toEqual(['reauth', 'delete_my_account:data', 'clearCache']);
    expect(localStorage.getItem('sb-test-auth-token')).toBe('session');
  });

  it('does not delete the auth user when delete_my_account fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    h.failures.delete_my_account = new Error('must_transfer_ownership');
    await start('account');
    expect(h.calls).toEqual(['reauth', 'delete_my_account:account']);
    expect(readPendingAccountDeletion(h.user.id)).toBe(null);
  });

  it('keeps the session on failure and retries only delete-account', async () => {
    h.ios = true;
    h.user = {
      ...h.user,
      app_metadata: { provider: 'apple', providers: ['apple'] },
      identities: [{ provider: 'apple' }],
    };
    mount();
    const thrown = Object.assign(new Error('network'), { throwIt: true });
    h.failures['delete-account'] = [new Error('server error'), thrown];

    await start('account');
    expect(text(tree)).toContain(AUTH_DELETE_FAILED_MESSAGE);
    expect(text(tree)).not.toContain('החשבון נמחק');
    expect(h.calls).not.toContain('signOut');
    expect(h.calls).not.toContain('clearCache');
    expect(localStorage.getItem('sb-test-auth-token')).toBe('session');

    await click('נסה שוב להשלים את מחיקת החשבון');
    expect(text(tree)).toContain(AUTH_DELETE_FAILED_MESSAGE);
    expect(h.calls).not.toContain('signOut');

    // A reload restores the retry screen for the same user.
    mount();
    await click('נסה שוב להשלים את מחיקת החשבון');

    expect(h.calls).toEqual([
      'reauth',
      'delete_my_account:account',
      'apple-revoke',
      'delete-account',
      'delete-account',
      'delete-account',
      'clearCache',
      'localStorage.clear',
      'signOut',
    ]);
    expect(text(tree)).toContain('החשבון נמחק');
    expect(readPendingAccountDeletion(h.user.id)).toBe(null);
  });

  it('finishes when a retry finds that the previous attempt already deleted the auth user', async () => {
    const gone = {
      context: new Response(JSON.stringify({ error: 'not_authenticated', reason: 'user_not_found' }), { status: 401 }),
    };
    h.failures['delete-account'] = [new Error('lost response'), gone];
    await start('account');
    await click('נסה שוב להשלים את מחיקת החשבון');
    expect(h.calls.filter((c) => c === 'delete_my_account:account')).toHaveLength(1);
    expect(h.calls).toContain('signOut');
    expect(text(tree)).toContain('החשבון נמחק');
  });

  it('does not treat a generic 401 as a successful deletion', async () => {
    const unauthorized = {
      context: new Response(JSON.stringify({ error: 'not_authenticated' }), { status: 401 }),
    };
    h.failures['delete-account'] = [unauthorized];
    await start('account');
    expect(h.calls).not.toContain('signOut');
    expect(text(tree)).toContain(AUTH_DELETE_FAILED_MESSAGE);
    clearPendingAccountDeletion(h.user.id);
  });

  it('blocks account deletion before reauth during admin impersonation', async () => {
    h.impersonating = true;
    mount();
    expect(text(tree)).toContain('אי אפשר למחוק חשבון או נתונים בזמן צפייה כמשתמש אחר');
    expect(walk(tree).some((n) => n.type === 'button')).toBe(false);
    expect(h.calls).not.toContain('delete_my_account:account');
    expect(h.calls).not.toContain('delete-account');
    expect(h.calls).not.toContain('signOut');
    expect(h.calls).toEqual([]);
  });

  it('blocks deletion if impersonation starts on the confirmation screen', async () => {
    await click('מחק את החשבון לצמיתות');
    const input = walk(tree).find((n) => n.type === 'input' && n.props.type === 'password');
    input.props.onChange({ target: { value: 'secret' } });
    render();
    const button = walk(tree).find((n) => n.type === 'button' && text(n).includes('מחק חשבון לצמיתות'));
    h.impersonating = true;
    await button.props.onClick();
    render();
    expect(h.calls).not.toContain('delete_my_account:account');
    expect(h.calls).not.toContain('delete-account');
    expect(h.calls).not.toContain('signOut');
    expect(h.calls).toEqual([]);
  });

  it('refuses both deletion commands in the DAL during admin impersonation', async () => {
    const { dal } = await import('@/lib/dal');
    h.impersonating = true;
    for (const [command, payload] of [
      ['account.deleteMine', { mode: 'account' }],
      ['account.deleteMine', { mode: 'data' }],
      ['account.deleteAuthUser', {}],
    ]) {
      const result = await dal.run(command, payload);
      expect(result.error?.message).toBe('impersonation_not_allowed');
    }
    expect(h.calls).toEqual([]);
  });
});
