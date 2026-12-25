import { describe, it, expect, vi } from 'vitest';
import {
  APPLE_REVOKE_TIMEOUT_MS,
  revokeAppleTokenAfterDelete,
  userHasAppleIdentity,
} from './appleRevoke';

describe('revokeAppleTokenAfterDelete', () => {
  it('invokes apple-revoke with the authorization code and does not throw on success', async () => {
    const invoke = vi.fn(async () => ({ data: { revoked: true }, error: null }));
    const reportError = vi.fn();
    await expect(revokeAppleTokenAfterDelete({
      authorizationCode: 'fresh-code',
      invoke,
      reportError,
    })).resolves.toEqual({ ok: true });
    expect(invoke).toHaveBeenCalledWith('apple-revoke', {
      body: { authorizationCode: 'fresh-code' },
    });
    expect(reportError).not.toHaveBeenCalled();
  });

  it('logs a missing code for an Apple user and still resolves', async () => {
    const invoke = vi.fn();
    const reportError = vi.fn();
    await expect(revokeAppleTokenAfterDelete({
      authorizationCode: null,
      appleUser: true,
      invoke,
      reportError,
    })).resolves.toEqual({ ok: false, reason: 'missing_code' });
    expect(invoke).not.toHaveBeenCalled();
    expect(reportError).toHaveBeenCalledWith(
      'apple_revoke_missing_code',
      expect.any(Error),
    );
  });

  it('stays silent when a non-Apple user has no code', async () => {
    const reportError = vi.fn();
    await revokeAppleTokenAfterDelete({
      authorizationCode: '',
      appleUser: false,
      invoke: vi.fn(),
      reportError,
    });
    expect(reportError).not.toHaveBeenCalled();
  });

  it('logs an invoke error (function missing or 5xx) and does not throw', async () => {
    const invoke = vi.fn(async () => ({
      data: null,
      error: new Error('Edge Function returned a non-2xx status code'),
    }));
    const reportError = vi.fn();
    await expect(revokeAppleTokenAfterDelete({
      authorizationCode: 'fresh-code',
      invoke,
      reportError,
    })).resolves.toEqual({ ok: false, reason: 'invoke_error' });
    expect(reportError).toHaveBeenCalledWith('apple_revoke_failed', expect.any(Error));
  });

  it('logs a thrown network failure and does not throw', async () => {
    const invoke = vi.fn(async () => {
      throw new Error('Failed to send a request to the Edge Function');
    });
    const reportError = vi.fn();
    await expect(revokeAppleTokenAfterDelete({
      authorizationCode: 'fresh-code',
      invoke,
      reportError,
    })).resolves.toEqual({ ok: false, reason: 'threw' });
    expect(reportError).toHaveBeenCalledWith('apple_revoke_failed', expect.any(Error));
  });

  it('times out a hung invoke so deletion cannot stick on the spinner', async () => {
    const invoke = vi.fn(() => new Promise(() => {}));
    const reportError = vi.fn();
    const withTimeout = vi.fn(async () => {
      throw new Error('supabase query timeout: apple-revoke');
    });
    await expect(revokeAppleTokenAfterDelete({
      authorizationCode: 'fresh-code',
      invoke,
      reportError,
      withTimeout,
    })).resolves.toEqual({ ok: false, reason: 'threw' });
    expect(withTimeout).toHaveBeenCalledWith(
      expect.any(Promise),
      'apple-revoke',
      APPLE_REVOKE_TIMEOUT_MS,
    );
    expect(reportError).toHaveBeenCalled();
  });
});

describe('userHasAppleIdentity', () => {
  it('reads Apple from identities or app_metadata', () => {
    expect(userHasAppleIdentity({ identities: [{ provider: 'apple' }] })).toBe(true);
    expect(userHasAppleIdentity({ app_metadata: { providers: ['apple'] } })).toBe(true);
    expect(userHasAppleIdentity({ identities: [{ provider: 'email' }] })).toBe(false);
    expect(userHasAppleIdentity(null)).toBe(false);
  });
});
