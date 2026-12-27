/**
 * Remembers that delete_my_account('account') succeeded but the auth user may
 * still exist. Survives a reload so the user can retry only the last step.
 * Stores no credentials or tokens.
 */
const PREFIX = 'cr_pending_account_deletion_';
const memory = new Map();

export const AUTH_DELETE_FAILED_MESSAGE =
  'הנתונים שלך נמחקו, אבל לא הצלחנו לוודא שמחיקת חשבון ההתחברות הושלמה. נסה שוב כדי להשלים את המחיקה.';

export function readPendingAccountDeletion(userId) {
  if (!userId) return null;
  const key = PREFIX + userId;
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (raw) {
      const value = JSON.parse(raw);
      if (value && typeof value === 'object') return value;
    }
  } catch {
    // Fall back to memory when storage is unavailable.
  }
  return memory.get(key) || null;
}

export function writePendingAccountDeletion(userId, value = { applePending: false }) {
  if (!userId) return;
  const key = PREFIX + userId;
  memory.set(key, value);
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Memory still covers retries on the same page.
  }
}

export function clearPendingAccountDeletion(userId) {
  if (!userId) return;
  const key = PREFIX + userId;
  memory.delete(key);
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    // Ignore unavailable storage.
  }
}

/**
 * True only when the delete-account function reports that the Auth server
 * itself said this token's user no longer exists. This recovers the case where
 * deletion succeeded but the response was lost.
 */
export async function isAlreadyDeletedError(error) {
  try {
    const context = error?.context;
    if (!context || context.status !== 401 || typeof context.clone !== 'function') return false;
    const body = await context.clone().json();
    return body?.reason === 'user_not_found';
  } catch {
    return false;
  }
}

export async function finishAuthDeletion(dal) {
  let result;
  try {
    result = await dal.run('account.deleteAuthUser', {});
  } catch (error) {
    if (await isAlreadyDeletedError(error)) return { error: null };
    return { error: error || new Error('auth_delete_failed') };
  }
  if (result?.error) {
    if (await isAlreadyDeletedError(result.error)) return { error: null };
    return { error: result.error };
  }
  if (result?.data?.ok !== true) {
    return { error: new Error('auth_delete_unconfirmed') };
  }
  return { error: null };
}
