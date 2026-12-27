/**
 * Best-effort Sign in with Apple token revocation after account deletion.
 *
 * Guideline 5.1.1(v) requires the revoke call. A failure here must NOT
 * block deletion: the same guideline also requires that the user can
 * delete the account. The failure is logged to app_errors so a broken
 * revoke is a compliance signal rather than a stuck screen.
 *
 * Extracted from DeleteAccount.jsx so the failure paths can be unit
 * tested without mounting the page.
 */

export const APPLE_REVOKE_TIMEOUT_MS = 8000;

/**
 * @param {object} args
 * @param {string|null|undefined} args.authorizationCode
 * @param {boolean} [args.appleUser]  signed-in user has an Apple identity
 * @param {(name: string, opts: { body: object }) => Promise<{ error?: unknown }>} args.invoke
 * @param {(type: string, error: unknown) => void} args.reportError
 * @param {(promise: Promise<unknown>, label: string, ms?: number) => Promise<unknown>} [args.withTimeout]
 */
export async function revokeAppleTokenAfterDelete({
  authorizationCode,
  appleUser = false,
  invoke,
  reportError,
  withTimeout,
} = {}) {
  if (!authorizationCode) {
    if (appleUser) {
      reportError(
        'apple_revoke_missing_code',
        new Error('no authorizationCode available at deletion time'),
      );
    }
    return { ok: false, reason: 'missing_code' };
  }

  try {
    const pending = invoke('apple-revoke', {
      body: { authorizationCode },
    });
    const result = withTimeout
      ? await withTimeout(pending, 'apple-revoke', APPLE_REVOKE_TIMEOUT_MS)
      : await pending;
    if (result?.error) {
      reportError('apple_revoke_failed', result.error);
      return { ok: false, reason: 'invoke_error' };
    }
    return { ok: true };
  } catch (e) {
    reportError('apple_revoke_failed', e);
    return { ok: false, reason: 'threw' };
  }
}

/** True when the Supabase user carries an Apple identity. */
export function userHasAppleIdentity(user) {
  if (!user) return false;
  const providers = [
    user.app_metadata?.provider,
    ...(user.app_metadata?.providers || []),
    ...(user.identities || []).map((i) => i?.provider),
  ];
  return providers.includes('apple');
}
