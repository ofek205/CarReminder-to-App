/**
 * Normalize a stored date into the YYYY-MM-DD shape every date field
 * in this app reads and writes.
 *
 * Why this exists:
 *   Postgres DATE columns usually arrive as "YYYY-MM-DD", but views,
 *   gov.il payloads, and older cached rows sometimes carry a full
 *   timestamp ("2026-06-01T00:00:00+00:00"). The in-app DateInput can
 *   parse that; a native <input type="date"> cannot — it renders blank
 *   and, inside a transformed dialog, often ignores taps. Callers that
 *   persist a date should also write the normalized form so the next
 *   read is a plain calendar day.
 */

const ISO_DAY = /^(\d{4}-\d{2}-\d{2})(?:$|[T ])/;

export function normalizeIsoDate(value) {
  if (value == null || value === '') return '';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const raw = String(value).trim();
  const match = raw.match(ISO_DAY);
  if (!match) return '';
  const iso = match[1];
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return '';
  }
  return iso;
}
