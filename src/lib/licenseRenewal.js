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
 * Refresh vehicle queries after a renewal write without awaiting a
 * refetch. Awaiting refetchQueries held the dialog on "שומר…" whenever
 * the matching vehicle query stalled, even after the date was already
 * saved. Invalidation is enough: active observers refetch on their own.
 */
export function refreshVehicleQueriesAfterRenewal(queryClient) {
  if (!queryClient?.invalidateQueries) return Promise.resolve();
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ['vehicle'] }),
    queryClient.invalidateQueries({ queryKey: ['vehicles'] }),
    queryClient.invalidateQueries({ queryKey: ['my-vehicles'] }),
  ]);
}
