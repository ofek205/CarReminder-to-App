import { describe, it, expect } from 'vitest';
import { localizeAuthError } from './localizeAuthError';

describe('localizeAuthError', () => {
  it('maps the browser offline fetch failure to Hebrew', () => {
    expect(localizeAuthError('Failed to fetch')).toBe(
      'בעיית רשת. בדוק/י את החיבור ונסה/י שוב.',
    );
  });

  it('maps Firefox, Safari, and explicit offline wording the same way', () => {
    const hebrew = 'בעיית רשת. בדוק/י את החיבור ונסה/י שוב.';
    expect(localizeAuthError('NetworkError when attempting to fetch resource.')).toBe(hebrew);
    expect(localizeAuthError('Load failed')).toBe(hebrew);
    expect(localizeAuthError('The Internet connection appears to be offline.')).toBe(hebrew);
  });

  it('keeps the collapsed login-credentials message', () => {
    expect(localizeAuthError('Invalid login credentials')).toBe(
      'אימייל או סיסמה שגויים. אם הבעיה חוזרת — אפס/י סיסמה.',
    );
  });

  it('never returns the raw English input for an unknown error', () => {
    const raw = 'Something exploded in English';
    const localized = localizeAuthError(raw);
    expect(localized).not.toBe(raw);
    expect(localized).toMatch(/[\u0590-\u05FF]/);
  });
});
