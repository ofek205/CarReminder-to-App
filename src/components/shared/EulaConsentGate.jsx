import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { createPageUrl } from '@/utils';
import { useAuth } from '@/components/shared/GuestContext';
import useViewAs from '@/hooks/useViewAs';
import { supabase } from '@/lib/supabase';
import { C } from '@/lib/designTokens';
import logo from '@/assets/logo.png';
import {
  EULA_GATE_ALLOW,
  EULA_GATE_PROMPT,
  EULA_GATE_RETRY,
  EULA_GATE_SKIP_PATHS,
  currentPendingPayload,
  decideEulaGate,
  persistEulaAcceptance,
  resolveEulaGate,
  clearPendingEula,
  isEulaAllowedCached,
  markEulaAllowed,
  clearEulaAllowCache,
} from '@/lib/eulaAcceptance';

const AUTH_GREEN = '#4B7A53';

/**
 * Blocking EULA screen for accounts created on or after EULA_GATE_CUTOFF
 * that have not accepted the current terms + privacy versions. Covers
 * OAuth returns that never passed the signup checkbox: web redirect,
 * native Apple sheet, and the Capacitor deep-link callback.
 *
 * Accounts created before the cutoff are grandfathered and never see
 * this screen, even if eula_acceptances has no rows.
 *
 * Decline signs the user out. There is no dismiss control, so navigating
 * away cannot skip the gate — Layout replaces the app with this screen.
 */
export default function EulaConsentGate({ children }) {
  const { isAuthenticated, isGuest, isLoading, user } = useAuth();
  const viewAs = useViewAs();
  const location = useLocation();
  const navigate = useNavigate();

  const [phase, setPhase] = useState('idle'); // idle | checking | prompt | retry | allow
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const skip = !isAuthenticated
    || isGuest
    || !!viewAs
    || EULA_GATE_SKIP_PATHS.has(location.pathname);

  const runCheck = useCallback(async () => {
    if (!user?.id) return;
    if (isEulaAllowedCached(user.id)) {
      setPhase('allow');
      return;
    }
    setPhase('checking');
    setError('');
    const result = await resolveEulaGate(user.id, user.created_at);
    if (result.decision === EULA_GATE_ALLOW) {
      setPhase('allow');
      return;
    }
    if (result.decision === EULA_GATE_RETRY) {
      setPhase('retry');
      setError(result.error
        ? 'לא הצלחנו לשמור את אישור התנאים. בדוק/י את החיבור ונסה/י שוב'
        : 'לא הצלחנו לבדוק את אישור התנאים. בדוק/י את החיבור ונסה/י שוב');
      return;
    }
    setPhase('prompt');
  }, [user?.id, user?.created_at]);

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      clearEulaAllowCache();
      setPhase('idle');
      return;
    }
    if (skip) {
      setPhase('idle');
      return;
    }
    runCheck();
  }, [isLoading, isAuthenticated, skip, runCheck]);

  // DEV-only preview so the blocking screen can be opened without a real
  // OAuth round-trip or a production account. Dead-code-eliminated from
  // production builds, same pattern as window.__aiConsentAsk.
  const [devPreview, setDevPreview] = useState(false);
  useEffect(() => {
    if (!import.meta.env?.DEV) return undefined;
    try {
      if (sessionStorage.getItem('cr_eula_gate_preview') === '1') setDevPreview(true);
    } catch { /* private mode */ }
    window.__eulaGatePreview = () => {
      try { sessionStorage.setItem('cr_eula_gate_preview', '1'); } catch { /* ignore */ }
      setDevPreview(true);
    };
    return () => { try { delete window.__eulaGatePreview; } catch { /* ignore */ } };
  }, []);

  const handleDecline = async () => {
    const decision = decideEulaGate({ declined: true });
    if (decision !== 'sign_out') return;
    clearPendingEula();
    clearEulaAllowCache();
    try { sessionStorage.removeItem('cr_eula_gate_preview'); } catch { /* ignore */ }
    setDevPreview(false);
    try { await supabase.auth.signOut(); } catch { /* still leave the app */ }
    navigate(createPageUrl('Auth'), { replace: true });
  };

  const handleAccept = async () => {
    if (!termsAccepted) {
      setError('יש לאשר את תנאי השימוש ומדיניות הפרטיות כדי להמשיך');
      return;
    }
    if (!user?.id) {
      // DEV preview without a session: dismiss locally, never write.
      if (devPreview) {
        try { sessionStorage.removeItem('cr_eula_gate_preview'); } catch { /* ignore */ }
        setDevPreview(false);
        setPhase('allow');
        return;
      }
      setError('לא הצלחנו לשמור את האישור. נסה/י שוב');
      return;
    }
    setSaving(true);
    setError('');
    const written = await persistEulaAcceptance(user.id, currentPendingPayload());
    setSaving(false);
    if (!written.ok) {
      setPhase('retry');
      setError('לא הצלחנו לשמור את האישור. בדוק/י את החיבור ונסה/י שוב');
      return;
    }
    clearPendingEula();
    markEulaAllowed(user.id);
    try { sessionStorage.removeItem('cr_eula_gate_preview'); } catch { /* ignore */ }
    setDevPreview(false);
    setPhase('allow');
  };

  if (devPreview) {
    return (
      <ConsentScreen
        termsAccepted={termsAccepted}
        setTermsAccepted={setTermsAccepted}
        error={error}
        saving={saving}
        onAccept={handleAccept}
        onDecline={handleDecline}
      />
    );
  }

  if (skip || phase === 'allow' || isEulaAllowedCached(user?.id)) return children;

  if (isLoading || phase === 'idle' || phase === 'checking') {
    return (
      <div className="min-h-screen flex items-center justify-center" dir="rtl" style={{
        background: C.bg,
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}>
        <div className="flex flex-col items-center gap-4">
          <div className="w-16 h-16 rounded-2xl overflow-hidden">
            <img src={logo} alt="" className="w-full h-full object-contain" />
          </div>
          <div className="h-8 w-8 border-3 rounded-full animate-spin"
            style={{ borderColor: C.border, borderTopColor: AUTH_GREEN }} />
          <p className="text-sm font-semibold" style={{ color: C.muted }}>בודק אישור תנאים...</p>
        </div>
      </div>
    );
  }

  if (phase === 'retry') {
    return (
      <div className="min-h-screen flex items-center justify-center px-5" dir="rtl" style={{
        background: C.bg,
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}>
        <div className="w-full max-w-md text-center">
          <p className="text-sm font-semibold mb-4" style={{ color: C.text }}>{error}</p>
          <button type="button" onClick={runCheck}
            className="w-full py-4 rounded-2xl font-bold text-base"
            style={{ background: `linear-gradient(135deg, ${C.primary} 0%, ${AUTH_GREEN} 100%)`, color: 'white' }}>
            נסה שוב
          </button>
          <button type="button" onClick={handleDecline}
            className="w-full py-3 mt-2 text-sm font-bold"
            style={{ color: C.muted }}>
            יציאה
          </button>
        </div>
      </div>
    );
  }

  if (phase === EULA_GATE_PROMPT || phase === 'prompt') {
    return (
      <ConsentScreen
        termsAccepted={termsAccepted}
        setTermsAccepted={setTermsAccepted}
        error={error}
        saving={saving}
        onAccept={handleAccept}
        onDecline={handleDecline}
      />
    );
  }

  return children;
}

function ConsentScreen({ termsAccepted, setTermsAccepted, error, saving, onAccept, onDecline }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-5" dir="rtl"
      style={{
        background: C.bg,
        fontFamily: 'system-ui, -apple-system, sans-serif',
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}>
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-6">
          <div className="w-16 h-16 rounded-2xl overflow-hidden mb-4"
            style={{ boxShadow: '0 8px 32px rgba(0,0,0,0.12)' }}>
            <img src={logo} alt="CarReminder" className="w-full h-full object-contain" />
          </div>
          <h1 className="font-bold text-center leading-tight mb-2"
            style={{ fontSize: '1.45rem', color: C.text }}>
            צריך לאשר את התנאים
          </h1>
          <p className="text-sm text-center leading-relaxed" style={{ color: C.muted }}>
            כדי להמשיך ל-CarReminder, אשר/י את תנאי השימוש ואת מדיניות הפרטיות
          </p>
        </div>

        <div className="px-1 mb-4" style={{ color: C.text }}>
          <label className="flex items-start gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={termsAccepted}
              onChange={(e) => setTermsAccepted(e.target.checked)}
              className="w-4 h-4 rounded cursor-pointer mt-0.5 flex-shrink-0"
              style={{ accentColor: AUTH_GREEN }}
              aria-describedby="eula-gate-help"
            />
            <span id="eula-gate-help" className="text-xs leading-relaxed font-medium">
              קראתי ואני מאשר/ת את תנאי השימוש ואת מדיניות הפרטיות
            </span>
          </label>
          <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 ms-6 text-xs font-bold">
            <Link to={createPageUrl('TermsOfService')} target="_blank" rel="noopener noreferrer"
              className="underline" style={{ color: AUTH_GREEN }}>
              תנאי השימוש
            </Link>
            <Link to={createPageUrl('PrivacyPolicy')} target="_blank" rel="noopener noreferrer"
              className="underline" style={{ color: AUTH_GREEN }}>
              מדיניות הפרטיות
            </Link>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm font-semibold mb-3"
            style={{ background: C.errorBg, color: C.error, border: `1px solid ${C.errorBorder}` }}>
            <span className="shrink-0 mt-0.5">⚠</span>
            <span>{error}</span>
          </div>
        )}

        <button type="button" onClick={onAccept} disabled={saving}
          className="w-full py-4 rounded-2xl font-bold text-base transition-all duration-200 active:scale-[0.98]"
          style={{
            background: saving ? C.gray400 : `linear-gradient(135deg, ${C.primary} 0%, ${AUTH_GREEN} 100%)`,
            color: 'white',
            cursor: saving ? 'not-allowed' : 'pointer',
          }}>
          {saving ? 'שומר...' : 'מאשר/ת וממשיך/ה'}
        </button>

        <button type="button" onClick={onDecline} disabled={saving}
          className="w-full py-3 mt-2 text-sm font-bold"
          style={{ color: C.muted }}>
          לא מאשר/ת, יציאה
        </button>
      </div>
    </div>
  );
}
