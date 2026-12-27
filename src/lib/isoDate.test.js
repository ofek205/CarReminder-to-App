import { describe, it, expect } from 'vitest';
import { normalizeIsoDate } from './isoDate';

describe('normalizeIsoDate', () => {
  it('keeps a plain calendar day', () => {
    expect(normalizeIsoDate('2027-08-15')).toBe('2027-08-15');
  });

  it('strips a timestamp so a native date input can show the day', () => {
    // Root cause for a blank iOS renewal field: DATE values sometimes
    // arrive as timestamps, and <input type="date"> rejects anything
    // that is not YYYY-MM-DD.
    expect(normalizeIsoDate('2026-06-01T00:00:00+00:00')).toBe('2026-06-01');
    expect(normalizeIsoDate('2026-06-01T00:00:00.000Z')).toBe('2026-06-01');
    expect(normalizeIsoDate('2026-06-01 00:00:00')).toBe('2026-06-01');
  });

  it('rejects trailing garbage after an otherwise valid day', () => {
    expect(normalizeIsoDate('2026-05-01foo')).toBe('');
  });

  it('returns empty for missing or impossible values', () => {
    expect(normalizeIsoDate('')).toBe('');
    expect(normalizeIsoDate(null)).toBe('');
    expect(normalizeIsoDate('31/02/2027')).toBe('');
    expect(normalizeIsoDate('2027-02-31')).toBe('');
    expect(normalizeIsoDate({ split: true })).toBe('');
  });
});
