import process from 'node:process';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { daysUntil } from '@/components/shared/ReminderEngine';

/**
 * Fleet (and several sibling screens) used to parse 'YYYY-MM-DD' as UTC
 * midnight and Math.ceil the hour fraction. In Asia/Jerusalem that made
 * "expired yesterday" round to 0 for the first 2–3 hours after local
 * midnight. These cases pin the shared helper those screens now call.
 */

const ORIGINAL_TZ = process.env.TZ;

function freeze(iso) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
}

beforeAll(() => {
  process.env.TZ = 'Asia/Jerusalem';
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

describe('daysUntil calendar days in Asia/Jerusalem', () => {
  it('uses Asia/Jerusalem so midnight cases match Israeli local time', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('Asia/Jerusalem');
  });

  describe('winter (IST, UTC+2) around local midnight', () => {
    // 2026-12-25 00:30 Asia/Jerusalem
    const justAfterMidnight = '2026-12-24T22:30:00.000Z';
    // 2026-12-25 23:30 Asia/Jerusalem
    const justBeforeMidnight = '2026-12-25T21:30:00.000Z';

    it('due today is 0 just after local midnight', () => {
      freeze(justAfterMidnight);
      expect(daysUntil('2026-12-25')).toBe(0);
    });

    it('expired yesterday is -1 just after local midnight', () => {
      freeze(justAfterMidnight);
      expect(daysUntil('2026-12-24')).toBe(-1);
    });

    it('due tomorrow is 1 just after local midnight', () => {
      freeze(justAfterMidnight);
      expect(daysUntil('2026-12-26')).toBe(1);
    });

    it('due today is 0 just before local midnight', () => {
      freeze(justBeforeMidnight);
      expect(daysUntil('2026-12-25')).toBe(0);
    });

    it('expired yesterday is -1 just before local midnight', () => {
      freeze(justBeforeMidnight);
      expect(daysUntil('2026-12-24')).toBe(-1);
    });

    it('due tomorrow is 1 just before local midnight', () => {
      freeze(justBeforeMidnight);
      expect(daysUntil('2026-12-26')).toBe(1);
    });
  });

  describe('summer (IDT, UTC+3) around local midnight', () => {
    // 2026-07-15 00:30 Asia/Jerusalem
    const justAfterMidnight = '2026-07-14T21:30:00.000Z';

    it('due today is 0 just after local midnight', () => {
      freeze(justAfterMidnight);
      expect(daysUntil('2026-07-15')).toBe(0);
    });

    it('expired yesterday is -1 just after local midnight', () => {
      freeze(justAfterMidnight);
      expect(daysUntil('2026-07-14')).toBe(-1);
    });

    it('due tomorrow is 1 just after local midnight', () => {
      freeze(justAfterMidnight);
      expect(daysUntil('2026-07-16')).toBe(1);
    });
  });

  it('returns null for missing or invalid dates', () => {
    freeze('2026-12-25T10:00:00.000Z');
    expect(daysUntil(null)).toBeNull();
    expect(daysUntil('')).toBeNull();
    expect(daysUntil('not-a-date')).toBeNull();
  });
});
