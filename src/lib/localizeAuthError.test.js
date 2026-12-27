import { describe, it, expect } from 'vitest';
import { localizeAuthError } from './localizeAuthError';

const NETWORK = 'בעיית רשת. בדוק/י את החיבור ונסה/י שוב.';
const LOGIN_FALLBACK = 'שגיאה בהתחברות. נסה/י שוב.';
const EMAIL_FALLBACK = 'שליחת האימייל נכשלה. נסה/י שוב או פנה/י לתמיכה.';
const LOGIN_RATE = 'יותר מדי ניסיונות. נסה/י שוב בעוד כמה דקות.';
const EMAIL_RATE = 'נשלחו יותר מדי אימיילים. נסה/י שוב בעוד מספר דקות.';
const CREDENTIALS = 'אימייל או סיסמה שגויים. אם הבעיה חוזרת, אפס/י סיסמה.';

describe('localizeAuthError', () => {
  it('maps the browser offline fetch failure to Hebrew', () => {
    expect(localizeAuthError('Failed to fetch', 'login')).toBe(NETWORK);
    expect(localizeAuthError('Failed to fetch', 'oauth')).toBe(NETWORK);
    expect(localizeAuthError('Failed to fetch', 'email')).toBe(NETWORK);
  });

  it('maps Firefox, Safari, and explicit offline wording the same way', () => {
    expect(localizeAuthError('NetworkError when attempting to fetch resource.', 'login')).toBe(NETWORK);
    expect(localizeAuthError('Load failed', 'oauth')).toBe(NETWORK);
    expect(localizeAuthError('The Internet connection appears to be offline.', 'email')).toBe(NETWORK);
  });

  it('uses a login/OAuth fallback instead of the email-sending fallback', () => {
    expect(localizeAuthError('Something exploded in English', 'login')).toBe(LOGIN_FALLBACK);
    expect(localizeAuthError('Something exploded in English', 'oauth')).toBe(LOGIN_FALLBACK);
    expect(localizeAuthError('Something exploded in English', 'email')).toBe(EMAIL_FALLBACK);
  });

  it('maps Email not confirmed to a dedicated Hebrew message', () => {
    expect(localizeAuthError('Email not confirmed', 'login')).toBe(
      'יש לאמת את כתובת האימייל לפני ההתחברות.',
    );
  });

  it('uses a neutral rate-limit message for login/OAuth and email wording for email flows', () => {
    expect(localizeAuthError('Rate limit exceeded', 'login')).toBe(LOGIN_RATE);
    expect(localizeAuthError('Too many requests', 'oauth')).toBe(LOGIN_RATE);
    expect(localizeAuthError('For security purposes, you can only request this after 60 seconds', 'email')).toBe(
      EMAIL_RATE,
    );
  });

  it('maps User is banned and unknown server errors in login context to the login fallback', () => {
    expect(localizeAuthError('User is banned', 'login')).toBe(LOGIN_FALLBACK);
    expect(localizeAuthError('Database error querying schema', 'login')).toBe(LOGIN_FALLBACK);
    expect(localizeAuthError('User is banned', 'oauth')).toBe(LOGIN_FALLBACK);
  });

  it('keeps the collapsed login-credentials message', () => {
    expect(localizeAuthError('Invalid login credentials', 'login')).toBe(CREDENTIALS);
    expect(localizeAuthError('User not found', 'login')).toBe(CREDENTIALS);
    expect(CREDENTIALS).not.toContain('—');
  });

  it('never returns the raw English input for an unknown error', () => {
    const raw = 'Something exploded in English';
    const localized = localizeAuthError(raw, 'login');
    expect(localized).not.toBe(raw);
    expect(localized).toMatch(/[\u0590-\u05FF]/);
  });
});
