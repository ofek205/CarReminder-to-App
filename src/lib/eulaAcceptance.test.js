import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  TOS_VERSION,
  PRIVACY_VERSION,
  EULA_GATE_CUTOFF,
  EULA_GATE_ALLOW,
  EULA_GATE_PERSIST,
  EULA_GATE_PROMPT,
  EULA_GATE_SIGN_OUT,
  EULA_GATE_RETRY,
  hasCurrentEulaAcceptance,
  pendingMatchesCurrent,
  isAccountSubjectToEulaGate,
  decideEulaGate,
  resolveEulaGate,
  persistEulaAcceptance,
  stashPendingEula,
  readPendingEula,
  clearPendingEula,
  clearEulaAllowCache,
  isEulaAllowedCached,
} from './eulaAcceptance';

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn(),
  },
}));

vi.mock('@/lib/dal', () => ({
  dal: { run: vi.fn() },
}));

vi.mock('@/lib/supabaseQuery', async (importOriginal) => importOriginal());

import { supabase } from '@/lib/supabase';
import { dal } from '@/lib/dal';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => map.clear(),
  };
}

beforeEach(() => {
  globalThis.sessionStorage = memoryStorage();
});

afterEach(() => {
  delete globalThis.sessionStorage;
});

const currentRows = [
  { document_type: 'tos', document_version: TOS_VERSION },
  { document_type: 'privacy', document_version: PRIVACY_VERSION },
];

const pendingCurrent = { tos: TOS_VERSION, privacy: PRIVACY_VERSION, ua: 'test-agent' };

const BEFORE_CUTOFF = '2026-12-26T23:59:59.000Z';
const AT_CUTOFF = EULA_GATE_CUTOFF;
const AFTER_CUTOFF = '2026-12-27T12:00:00.000Z';

function mockSelect(result) {
  const eq = vi.fn().mockResolvedValue(result);
  const select = vi.fn().mockReturnValue({ eq });
  supabase.from.mockReturnValue({ select });
  return { select, eq };
}

describe('hasCurrentEulaAcceptance', () => {
  it('is true only when both current-version rows exist', () => {
    expect(hasCurrentEulaAcceptance(currentRows)).toBe(true);
  });

  it('is false when a document is missing', () => {
    expect(hasCurrentEulaAcceptance([currentRows[0]])).toBe(false);
  });

  it('is false for an older document version', () => {
    expect(hasCurrentEulaAcceptance([
      { document_type: 'tos', document_version: '2020-01-01' },
      { document_type: 'privacy', document_version: '2020-01-01' },
    ])).toBe(false);
  });
});

describe('isAccountSubjectToEulaGate', () => {
  it('is false for accounts created before the cutoff', () => {
    expect(isAccountSubjectToEulaGate(BEFORE_CUTOFF)).toBe(false);
  });

  it('is true at the cutoff and after it', () => {
    expect(isAccountSubjectToEulaGate(AT_CUTOFF)).toBe(true);
    expect(isAccountSubjectToEulaGate(AFTER_CUTOFF)).toBe(true);
  });

  it('is false when created_at is missing or unparseable', () => {
    expect(isAccountSubjectToEulaGate(null)).toBe(false);
    expect(isAccountSubjectToEulaGate(undefined)).toBe(false);
    expect(isAccountSubjectToEulaGate('')).toBe(false);
    expect(isAccountSubjectToEulaGate('not-a-date')).toBe(false);
  });
});

describe('decideEulaGate', () => {
  it('allows an existing user created before the cutoff even with no rows', () => {
    expect(decideEulaGate({
      rows: [],
      pending: null,
      createdAt: BEFORE_CUTOFF,
    })).toBe(EULA_GATE_ALLOW);
  });

  it('persists pending consent for a new user who ticked the box before OAuth', () => {
    expect(decideEulaGate({
      rows: [],
      pending: pendingCurrent,
      createdAt: AFTER_CUTOFF,
    })).toBe(EULA_GATE_PERSIST);
  });

  it('prompts a new user created at/after the cutoff with no consent on record', () => {
    expect(decideEulaGate({
      rows: [],
      pending: null,
      createdAt: AT_CUTOFF,
    })).toBe(EULA_GATE_PROMPT);
    expect(decideEulaGate({
      rows: [],
      pending: null,
      createdAt: AFTER_CUTOFF,
    })).toBe(EULA_GATE_PROMPT);
  });

  it('does not prompt a new user who already accepted the current versions', () => {
    expect(decideEulaGate({
      rows: currentRows,
      pending: null,
      createdAt: AFTER_CUTOFF,
    })).toBe(EULA_GATE_ALLOW);
  });

  it('does not prompt when created_at is missing or invalid', () => {
    expect(decideEulaGate({ rows: [], pending: null, createdAt: null })).toBe(EULA_GATE_ALLOW);
    expect(decideEulaGate({ rows: [], pending: null, createdAt: 'bogus' })).toBe(EULA_GATE_ALLOW);
  });

  it('signs out when the user declines', () => {
    expect(decideEulaGate({
      rows: [],
      pending: null,
      declined: true,
      createdAt: AFTER_CUTOFF,
    })).toBe(EULA_GATE_SIGN_OUT);
  });

  it('retries when a post-cutoff acceptance read failed, even if a stash exists', () => {
    expect(decideEulaGate({
      rows: null,
      pending: pendingCurrent,
      fetchFailed: true,
      createdAt: AFTER_CUTOFF,
    })).toBe(EULA_GATE_RETRY);
  });

  it('does not retry-block a pre-cutoff user when the read failed', () => {
    expect(decideEulaGate({
      rows: null,
      pending: null,
      fetchFailed: true,
      createdAt: BEFORE_CUTOFF,
    })).toBe(EULA_GATE_ALLOW);
  });

  it('prompts when the stash is for an older version', () => {
    expect(pendingMatchesCurrent({ tos: '2020-01-01', privacy: '2020-01-01' })).toBe(false);
    expect(decideEulaGate({
      rows: [],
      pending: { tos: '2020-01-01', privacy: '2020-01-01' },
      createdAt: AFTER_CUTOFF,
    })).toBe(EULA_GATE_PROMPT);
  });
});

describe('pending stash', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it('round-trips the current versions', () => {
    stashPendingEula(pendingCurrent);
    expect(readPendingEula()).toEqual(pendingCurrent);
    clearPendingEula();
    expect(readPendingEula()).toBeNull();
  });
});

describe('resolveEulaGate', () => {
  beforeEach(() => {
    sessionStorage.clear();
    clearEulaAllowCache();
    vi.clearAllMocks();
  });

  it('allows an existing user created before the cutoff with no rows and does not prompt', async () => {
    const result = await resolveEulaGate('user-1', BEFORE_CUTOFF);
    expect(result.decision).toBe(EULA_GATE_ALLOW);
    expect(supabase.from).not.toHaveBeenCalled();
    expect(dal.run).not.toHaveBeenCalled();
  });

  it('allows a user whose created_at is missing or invalid without prompting', async () => {
    expect((await resolveEulaGate('user-1', null)).decision).toBe(EULA_GATE_ALLOW);
    clearEulaAllowCache();
    expect((await resolveEulaGate('user-1', 'not-a-date')).decision).toBe(EULA_GATE_ALLOW);
    expect(dal.run).not.toHaveBeenCalled();
  });

  it('persists a matching stash for a pre-cutoff user, then still allows if the write fails', async () => {
    stashPendingEula(pendingCurrent);
    dal.run.mockResolvedValue({ data: null, error: { message: 'network' } });
    const result = await resolveEulaGate('user-1', BEFORE_CUTOFF);
    expect(result.decision).toBe(EULA_GATE_ALLOW);
    expect(dal.run).toHaveBeenCalled();
  });

  it('lets a pre-cutoff user in immediately even if the leftover stash write never resolves', async () => {
    stashPendingEula(pendingCurrent);
    dal.run.mockReturnValue(new Promise(() => {}));
    const started = Date.now();
    const result = await resolveEulaGate('user-1', BEFORE_CUTOFF);
    expect(Date.now() - started).toBeLessThan(200);
    expect(result.decision).toBe(EULA_GATE_ALLOW);
    expect(isEulaAllowedCached('user-1')).toBe(true);
  });

  it('allows a new user created at/after the cutoff who already accepted, without writing', async () => {
    mockSelect({ data: currentRows, error: null });
    const result = await resolveEulaGate('user-1', AFTER_CUTOFF);
    expect(result.decision).toBe(EULA_GATE_ALLOW);
    expect(dal.run).not.toHaveBeenCalled();
  });

  it('writes the stashed consent for a new user created at/after the cutoff, then allows', async () => {
    mockSelect({ data: [], error: null });
    stashPendingEula(pendingCurrent);
    dal.run.mockResolvedValue({ data: null, error: null });
    const result = await resolveEulaGate('user-1', AFTER_CUTOFF);
    expect(result.decision).toBe(EULA_GATE_ALLOW);
    expect(dal.run).toHaveBeenCalledWith('telemetry.eulaAccept', {
      rows: [
        { user_id: 'user-1', document_type: 'tos', document_version: TOS_VERSION, user_agent: 'test-agent' },
        { user_id: 'user-1', document_type: 'privacy', document_version: PRIVACY_VERSION, user_agent: 'test-agent' },
      ],
    });
    expect(readPendingEula()).toBeNull();
  });

  it('prompts a new user created at/after the cutoff with no stash and no rows', async () => {
    mockSelect({ data: [], error: null });
    const result = await resolveEulaGate('user-1', AT_CUTOFF);
    expect(result.decision).toBe(EULA_GATE_PROMPT);
    expect(dal.run).not.toHaveBeenCalled();
  });

  it('treats a duplicate insert as already accepted', async () => {
    mockSelect({ data: [], error: null });
    stashPendingEula(pendingCurrent);
    dal.run.mockResolvedValue({ data: null, error: { code: '23505', message: 'duplicate' } });
    const result = await resolveEulaGate('user-1', AFTER_CUTOFF);
    expect(result.decision).toBe(EULA_GATE_ALLOW);
  });

  it('returns retry when a post-cutoff stash persist times out', async () => {
    vi.useFakeTimers();
    mockSelect({ data: [], error: null });
    stashPendingEula(pendingCurrent);
    dal.run.mockReturnValue(new Promise(() => {}));
    const pending = resolveEulaGate('user-1', AFTER_CUTOFF);
    await vi.advanceTimersByTimeAsync(8000);
    const result = await pending;
    expect(result.decision).toBe(EULA_GATE_RETRY);
    expect(result.error?.message).toMatch(/timeout/);
    vi.useRealTimers();
  });
});

describe('persistEulaAcceptance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves as an error when the write times out', async () => {
    vi.useFakeTimers();
    dal.run.mockReturnValue(new Promise(() => {}));
    const pending = persistEulaAcceptance('user-1', pendingCurrent);
    await vi.advanceTimersByTimeAsync(8000);
    const result = await pending;
    expect(result.ok).toBe(false);
    expect(result.error?.message).toMatch(/timeout/);
  });
});
