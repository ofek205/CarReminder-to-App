/**
 * Manual license / insurance renewal helpers.
 *
 * The vehicle-detail "חידשתי רישיון" dialog is the path users take when
 * they type a new תוקף by hand. These helpers keep the date that gets
 * written to the vehicle a plain YYYY-MM-DD, and keep the post-save
 * cache refresh from blocking the dialog on a hung refetch.
 */
import { normalizeIsoDate } from './isoDate';

export function renewalExpiryOrError(raw) {
  const expiry = normalizeIsoDate(raw);
  if (!expiry) return { ok: false, error: 'חסר תאריך תוקף', expiry: '' };
  return { ok: true, error: '', expiry };
}

export function renewalVehiclePatch(dateField, rawExpiry) {
  const { ok, expiry } = renewalExpiryOrError(rawExpiry);
  if (!ok || !dateField) return null;
  return { [dateField]: expiry };
}

/**
 * Refresh vehicle queries after a renewal write. TanStack Query 5
 * `invalidateQueries()` awaits active refetches by default, so callers
 * must not await this. Fire-and-forget keeps the dialog from sitting
 * on "שומר…" after the date write has already succeeded.
 */
export function refreshVehicleQueriesAfterRenewal(queryClient) {
  if (!queryClient?.invalidateQueries) return Promise.resolve();
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ['vehicle'] }),
    queryClient.invalidateQueries({ queryKey: ['vehicles'] }),
    queryClient.invalidateQueries({ queryKey: ['my-vehicles'] }),
  ]);
}

/** Start the cache refresh without blocking the save completion path. */
export function scheduleVehicleQueriesRefreshAfterRenewal(queryClient) {
  void refreshVehicleQueriesAfterRenewal(queryClient).catch(() => {});
}

/**
 * Finish a successful renewal write. The vehicle row is already saved
 * when this runs; cache refresh is scheduled and must not delay the
 * success card even if invalidateQueries never settles.
 */
export async function completeRenewalSave({ isGuest, queryClient }) {
  if (!isGuest) scheduleVehicleQueriesRefreshAfterRenewal(queryClient);
}
