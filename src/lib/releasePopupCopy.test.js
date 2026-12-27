import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import {
  RELEASE_HIGHLIGHTS,
  UPDATE_AVAILABLE_COPY,
  WHATS_NEW_COPY,
  APP_UPDATE_GATE_COPY,
  allReleasePopupStrings,
  storeUpdateCta,
} from './releasePopupCopy';

const EM_DASH = '\u2014';
const EN_DASH = '\u2013';
const BANNED = [
  'pro',
  'plus',
  'מנוי',
  'מנויים',
  'תמחור',
  'מחיר',
  'תשלום',
  'פרימיום',
  'premium',
  'subscription',
];

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const POPUP_FILES = [
  'src/lib/releasePopupCopy.js',
  'src/components/shared/ReleaseNotesPopup.jsx',
  'src/components/shared/UpdateAvailableBanner.jsx',
  'src/components/shared/AppUpdateGate.jsx',
  'src/components/shared/ReleaseHighlightList.jsx',
  'src/components/shared/updatePopupTheme.js',
];

describe('release popup copy', () => {
  it('lists the four real changes in this release wave', () => {
    expect(RELEASE_HIGHLIGHTS).toHaveLength(4);
    expect(RELEASE_HIGHLIGHTS.map((item) => item.title)).toEqual([
      'עיצוב רענן וקריא יותר',
      'מעבר חלק בין מסכים',
      'פרטי רכב מדויקים יותר',
      'ימים ותזכורות מדויקים יותר',
    ]);
  });

  it('keeps the update nudge and whats-new headlines in Hebrew', () => {
    expect(UPDATE_AVAILABLE_COPY.title).toBe('יש גרסה חדשה');
    expect(WHATS_NEW_COPY.defaultTitle).toBe('עדכון חדש כבר כאן');
    expect(APP_UPDATE_GATE_COPY.title).toBe('צריך לעדכן כדי להמשיך');
    expect(storeUpdateCta('Google Play')).toBe('עדכן ב-Google Play');
  });

  it('never uses em-dashes or en-dashes in user-facing copy', () => {
    for (const text of allReleasePopupStrings()) {
      expect(text.includes(EM_DASH), text).toBe(false);
      expect(text.includes(EN_DASH), text).toBe(false);
    }
  });

  it('never mentions paid plans, subscriptions, or pricing', () => {
    const blob = allReleasePopupStrings().join('\n').toLowerCase();
    for (const word of BANNED) {
      expect(blob.includes(word), word).toBe(false);
    }
  });

  it('keeps popup source files free of em-dashes and en-dashes', () => {
    for (const rel of POPUP_FILES) {
      const src = readFileSync(resolve(ROOT, rel), 'utf8');
      expect(src.includes(EM_DASH), rel).toBe(false);
      expect(src.includes(EN_DASH), rel).toBe(false);
    }
  });
});
