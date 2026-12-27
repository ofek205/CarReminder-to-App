// Map common Supabase auth errors to user-friendly Hebrew. Anything
// unrecognized falls through to a generic Hebrew message rather than
// surfacing raw English text.
//
// SECURITY: login-side errors are intentionally collapsed to a single
// message — both "user not found" and "invalid login credentials" map
// to the same Hebrew string. Distinct messages would let an attacker
// enumerate which emails belong to real users. See audit finding H-2
// (2026-05-12). The signup "already registered" message is left as-is
// because the UX guidance ("try to sign in") materially helps real
// users, and signup enumeration is mitigated by Supabase's per-IP
// rate limit + the verification email gate.
//
// context:
//   'login' | 'oauth' — sign-in flows; fallback and rate-limit copy
//                       must not talk about sending email.
//   'email'           — signup, password reset, resend verification.
export function localizeAuthError(msg, context = 'email') {
  const m = (msg || '').toLowerCase();
  const isSignIn = context === 'login' || context === 'oauth';

  if (m.includes('rate limit') || m.includes('too many') || m.includes('for security purposes')) {
    return isSignIn
      ? 'יותר מדי ניסיונות. נסה/י שוב בעוד כמה דקות.'
      : 'נשלחו יותר מדי אימיילים. נסה/י שוב בעוד מספר דקות.';
  }
  if (m.includes('redirect') && (m.includes('not allowed') || m.includes('invalid')))
    return 'שגיאת תצורה זמנית. אם הבעיה ממשיכה, פנה/י לתמיכה.';
  if (m.includes('email not confirmed'))
    return 'יש לאמת את כתובת האימייל לפני ההתחברות.';
  if (
    m.includes('user not found') ||
    m.includes('not registered') ||
    m.includes('no user') ||
    m.includes('invalid login credentials')
  ) return 'אימייל או סיסמה שגויים. אם הבעיה חוזרת, אפס/י סיסמה.';
  if (m.includes('already registered')) return 'האימייל הזה כבר רשום. נסה להתחבר.';
  // Chrome/Firefox: "Failed to fetch" / "NetworkError…". Safari: "Load failed".
  // Also catch an explicit offline signal if the auth client surfaces one.
  if (
    m.includes('network') ||
    m.includes('fetch') ||
    m.includes('offline') ||
    m.includes('load failed')
  )
    return 'בעיית רשת. בדוק/י את החיבור ונסה/י שוב.';
  return isSignIn
    ? 'שגיאה בהתחברות. נסה/י שוב.'
    : 'שליחת האימייל נכשלה. נסה/י שוב או פנה/י לתמיכה.';
}
