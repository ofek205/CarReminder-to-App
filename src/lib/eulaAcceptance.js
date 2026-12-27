/**
 * EULA / privacy acceptance — versions, pending stash, decision, persist.
 *
 * Apple Guideline 1.2 requires an explicit terms agreement before a new
 * account can use the app. Email signup already ticks a checkbox and writes
 * `eula_acceptances`. OAuth (Apple / Google, web redirect and native deep
 * link) can create an account from the login screen with no checkbox, and
 * the `cr_pending_eula` stash written on signup-mode OAuth was never read
 * after the session came back.
 *
 * The post-auth gate is the choke point: once a session exists, if the
 * current document versions are not on record, persist a pending stash
 * when one was given pre-auth, otherwise block the app until the user
 * accepts or signs out.
 *
 * Product decision 2026-12-27 (Option B): only accounts created on or
 * after EULA_GATE_CUTOFF see the blocking screen. Existing accounts
 * without rows are left alone. A missing/unparseable created_at is
 * treated as pre-cutoff so a partial user object cannot lock someone
 * out; Supabase Auth always sets created_at on a real user.
 *
 * Decision helpers are pure so they can be unit-tested without React or
 * a database. IO lives below them and reuses `telemetry.eulaAccept`.
 */

import { supabase } from '@/lib/supabase';
import { dal } from '@/lib/dal';
import { withTimeout } from '@/lib/supabaseQuery';

// Bumping either value invalidates prior acceptance and re-prompts.
// Keep in lock-step with supabase-add-ugc-moderation.sql comments.
export const TOS_VERSION = '2026-05-13';
export const PRIVACY_VERSION = '2026-05-13';

/**
 * Accounts created before this instant are grandfathered: they are not
 * shown EulaConsentGate even if eula_acceptances has no current-version
 * rows. Compared against Supabase Auth `user.created_at`.
 *
 * Inclusive: created_at === cutoff is gated.
 */
export const EULA_GATE_CUTOFF = '2026-12-27T00:00:00Z';

export const PENDING_EULA_KEY = 'cr_pending_eula';

export const EULA_GATE_ALLOW = 'allow';
export const EULA_GATE_PERSIST = 'persist_pending';
export const EULA_GATE_PROMPT = 'prompt';
export const EULA_GATE_SIGN_OUT = 'sign_out';
export const EULA_GATE_RETRY = 'retry';

/** Paths an authenticated-but-unaccepted user may still open. */
export const EULA_GATE_SKIP_PATHS = new Set([
  '/Auth',
  '/DeleteAccount',
  // Legal docs open in a new tab from the consent checkbox. Blocking
  // those pages would make the agreement unreadable.
  '/TermsOfService',
  '/PrivacyPolicy',
]);

export function currentUserAgent() {
  try {
    return String(navigator.userAgent || '').slice(0, 200) || null;
  } catch {
    return null;
  }
}

export function currentPendingPayload() {
  return {
    tos: TOS_VERSION,
    privacy: PRIVACY_VERSION,
    ua: currentUserAgent(),
  };
}

export function stashPendingEula(payload = currentPendingPayload()) {
  try {
    sessionStorage.setItem(PENDING_EULA_KEY, JSON.stringify({
      tos: payload.tos || TOS_VERSION,
      privacy: payload.privacy || PRIVACY_VERSION,
      ua: payload.ua || currentUserAgent(),
    }));
  } catch { /* private mode */ }
}

export function readPendingEula() {
  try {
    const raw = sessionStorage.getItem(PENDING_EULA_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingEula() {
  try { sessionStorage.removeItem(PENDING_EULA_KEY); } catch { /* private mode */ }
}

export function pendingMatchesCurrent(pending, tosVersion = TOS_VERSION, privacyVersion = PRIVACY_VERSION) {
  if (!pending || typeof pending !== 'object') return false;
  return pending.tos === tosVersion && pending.privacy === privacyVersion;
}

/**
 * True only when BOTH current-version rows exist. An older version, a
 * missing privacy row, or a non-array read is not acceptance.
 */
export function hasCurrentEulaAcceptance(rows, tosVersion = TOS_VERSION, privacyVersion = PRIVACY_VERSION) {
  if (!Array.isArray(rows)) return false;
  const hasTos = rows.some((r) => r?.document_type === 'tos' && r?.document_version === tosVersion);
  const hasPrivacy = rows.some((r) => r?.document_type === 'privacy' && r?.document_version === privacyVersion);
  return hasTos && hasPrivacy;
}

/**
 * Parse Supabase `user.created_at`. Returns epoch ms, or null when the
 * value is missing or not a real timestamp.
 */
export function parseAccountCreatedAt(createdAt) {
  if (createdAt == null || createdAt === '') return null;
  const ms = new Date(createdAt).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * True only when we can prove the account was created on or after the
 * cutoff. Missing/invalid created_at returns false (grandfather) so
 * existing users are not prompted by a partial session object.
 */
export function isAccountSubjectToEulaGate(createdAt, cutoff = EULA_GATE_CUTOFF) {
  const createdMs = parseAccountCreatedAt(createdAt);
  const cutoffMs = parseAccountCreatedAt(cutoff);
  if (createdMs == null || cutoffMs == null) return false;
  return createdMs >= cutoffMs;
}

/**
 * Pure gate decision.
 *
 * @param {object} input
 * @param {Array|null} input.rows          acceptance rows, or null if unread
 * @param {object|null} input.pending      stashed pre-auth consent
 * @param {boolean} [input.declined]       user refused the blocking screen
 * @param {boolean} [input.fetchFailed]    acceptance read failed
 * @param {string|null} [input.createdAt]  Supabase user.created_at
 * @returns {'allow'|'persist_pending'|'prompt'|'sign_out'|'retry'}
 */
export function decideEulaGate({
  rows,
  pending,
  declined = false,
  fetchFailed = false,
  createdAt,
  tosVersion = TOS_VERSION,
  privacyVersion = PRIVACY_VERSION,
  cutoff = EULA_GATE_CUTOFF,
} = {}) {
  if (declined) return EULA_GATE_SIGN_OUT;

  // Grandfathered accounts: never prompt, never retry-block. If they
  // happen to have a matching stash (e.g. they ticked signup), persist
  // it; otherwise allow. A failed read must not lock them out either.
  if (!isAccountSubjectToEulaGate(createdAt, cutoff)) {
    if (pendingMatchesCurrent(pending, tosVersion, privacyVersion)) return EULA_GATE_PERSIST;
    return EULA_GATE_ALLOW;
  }

  if (fetchFailed) return EULA_GATE_RETRY;
  if (hasCurrentEulaAcceptance(rows, tosVersion, privacyVersion)) return EULA_GATE_ALLOW;
  if (pendingMatchesCurrent(pending, tosVersion, privacyVersion)) return EULA_GATE_PERSIST;
  return EULA_GATE_PROMPT;
}

export function buildEulaRows(userId, stash = currentPendingPayload()) {
  const ua = stash?.ua || currentUserAgent();
  return [
    { user_id: userId, document_type: 'tos', document_version: stash?.tos || TOS_VERSION, user_agent: ua },
    { user_id: userId, document_type: 'privacy', document_version: stash?.privacy || PRIVACY_VERSION, user_agent: ua },
  ];
}

/**
 * Read this user's acceptance rows. Throws on failure so the gate can
 * fail closed instead of treating a network error as "already accepted".
 */
export async function fetchEulaAcceptances(userId) {
  if (!userId) throw new Error('missing user id');
  const { data, error } = await withTimeout(
    supabase
      .from('eula_acceptances')
      .select('document_type, document_version')
      .eq('user_id', userId),
    'eula_acceptances_read',
  );
  if (error) throw error;
  return data || [];
}

/**
 * Write the same two audit rows email signup writes. Duplicate
 * (user, doc, version) is success — the unique constraint is the
 * idempotency key.
 *
 * Resolves `{ ok: true }` only when the rows are stored (or already were).
 */
export async function persistEulaAcceptance(userId, stash = currentPendingPayload()) {
  if (!userId) return { ok: false, error: new Error('missing user id') };
  try {
    const rows = buildEulaRows(userId, stash);
    // dal.run has no timeout of its own. A stalled insert would otherwise
    // leave EulaConsentGate on the checking spinner with no retry path.
    const { error } = await withTimeout(
      dal.run('telemetry.eulaAccept', { rows }),
      'eula_acceptances_write',
    );
    if (error && error.code !== '23505') {
      return { ok: false, error };
    }
    // Leave the stash until the gate confirms the rows are readable.
    // Clearing here raced the post-auth read: a successful write plus a
    // fetch that had not yet seen the rows would look like "no consent".
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

// Layout remounts on every route, so a successful check is cached for
// this tab. Cleared on sign-out / decline so the next account is rechecked.
let allowedUserId = null;

export function markEulaAllowed(userId) {
  allowedUserId = userId || null;
}

export function isEulaAllowedCached(userId) {
  return !!userId && allowedUserId === userId;
}

export function clearEulaAllowCache() {
  allowedUserId = null;
}

/**
 * After a session exists: allow, persist pending consent, or prompt.
 * Used by the blocking gate so web redirects, native deep links, and
 * login-screen OAuth all share one path.
 */
export async function resolveEulaGate(userId, createdAt) {
  const pending = readPendingEula();

  // Pre-cutoff (or unknown created_at): never show the blocking screen.
  // A leftover stash is persisted in the background so a stalled write
  // cannot pin an existing user on the checking spinner.
  if (!isAccountSubjectToEulaGate(createdAt)) {
    if (pendingMatchesCurrent(pending)) {
      persistEulaAcceptance(userId, pending).catch(() => {});
    }
    clearPendingEula();
    markEulaAllowed(userId);
    return { decision: EULA_GATE_ALLOW };
  }

  let rows;
  try {
    rows = await fetchEulaAcceptances(userId);
  } catch (error) {
    return { decision: EULA_GATE_RETRY, error };
  }

  const decision = decideEulaGate({ rows, pending, createdAt });

  if (decision === EULA_GATE_ALLOW) {
    clearPendingEula();
    markEulaAllowed(userId);
    return { decision };
  }

  if (decision === EULA_GATE_PERSIST) {
    const written = await persistEulaAcceptance(userId, pending);
    if (written.ok) {
      clearPendingEula();
      markEulaAllowed(userId);
      return { decision: EULA_GATE_ALLOW };
    }
    // Could not record the pre-auth tick (including a write timeout).
    // Surface retry + sign-out rather than leaving the checking spinner up
    // or letting the user into the app with no audit row.
    return { decision: EULA_GATE_RETRY, error: written.error };
  }

  return { decision: EULA_GATE_PROMPT };
}
