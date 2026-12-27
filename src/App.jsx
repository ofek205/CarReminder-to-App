import React from 'react'
import { Toaster as SonnerToaster } from "sonner"
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { queryClientInstance } from '@/lib/query-client'
import { idbPersister, PERSIST_MAX_AGE, shouldDehydrateQuery, shouldDehydrateMutation } from '@/lib/query-persister'
import NavigationTracker from '@/lib/NavigationTracker'
import { pagesConfig } from './pages.config'
import { BrowserRouter as Router, Route, Routes } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import ViewAsRouteGuard from '@/components/shared/ViewAsRouteGuard';
import { PinGate } from '@/components/shared/PinLock';
import AppUpdateGate from '@/components/shared/AppUpdateGate';
import BootDebug from './pages/BootDebug';
import RootGate from './components/shared/RootGate';
import PageErrorBoundary from '@/components/shared/PageErrorBoundary';
import ReportBugDialog from '@/components/shared/ReportBugDialog';
import { C } from '@/lib/designTokens';
import { useIsRestoring } from '@tanstack/react-query';
import LoadingSpinner from '@/components/shared/LoadingSpinner';

const { Pages, Layout, mainPage } = pagesConfig;
const mainPageKey = mainPage ?? Object.keys(Pages)[0];
const MainPage = mainPageKey ? Pages[mainPageKey] : <></>;

// Suspense fallback shown while a lazy chunk is loading.
//
// Belt-and-suspenders against a class of bugs we hit on iOS Capacitor +
// WKWebView (iPadOS / iOS 26): dynamic `import()` for a lazy chunk
// occasionally hangs indefinitely — the fetch never resolves and never
// rejects, so React's Suspense stays "pending" forever and the user is
// trapped on a white-screen-with-spinner. The native splash has already
// been dismissed by then, the JS bundle is loaded, but the route's
// sub-bundle never lands. App Review flagged exactly this state as
// Guideline 2.1(a) "blank screen on launch".
//
// Recovery strategy:
//   - 5s: surface a discreet "still loading..." copy + a manual reload
//         button, so the user has agency before we auto-act.
//   - 8s: hard reload the WebView. WKWebView's module loader resets
//         on reload, so the second attempt almost always lands the
//         chunk. A sessionStorage TTL guard prevents reload loops if
//         the chunk is genuinely broken (we fall through to the
//         AppErrorBoundary's "משהו השתבש" UI on the third strike).
const SUSPENSE_AUTO_RELOAD_MS = 8000;
const SUSPENSE_HINT_AFTER_MS = 5000;
const SUSPENSE_RELOAD_TTL_MS = 30 * 1000;

const SuspenseFallback = () => {
  const [phase, setPhase] = React.useState('loading');

  React.useEffect(() => {
    const hintTimer = setTimeout(() => setPhase('slow'), SUSPENSE_HINT_AFTER_MS);
    const reloadTimer = setTimeout(() => {
      try {
        const lastAt = Number(sessionStorage.getItem('cr:suspense-reload-at') || 0);
        if (Date.now() - lastAt > SUSPENSE_RELOAD_TTL_MS) {
          sessionStorage.setItem('cr:suspense-reload-at', String(Date.now()));
          try { console.warn('[suspense] hung > 8s, auto-reloading WebView'); } catch {}
          window.location.reload();
        } else {
          // Already auto-reloaded in the last 30s and we're hung again.
          // Don't loop — leave the manual button visible.
          setPhase('stuck');
        }
      } catch {
        setPhase('stuck');
      }
    }, SUSPENSE_AUTO_RELOAD_MS);
    return () => { clearTimeout(hintTimer); clearTimeout(reloadTimer); };
  }, []);

  return (
    <div dir="rtl" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '60vh', fontFamily: 'system-ui' }}>
      <div style={{ textAlign: 'center', maxWidth: 280 }}>
        <div style={{ width: 40, height: 40, border: `3px solid ${C.border}`, borderTopColor: C.primary, borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 12px' }} />
        <p style={{ color: C.gray500, fontSize: 14, marginBottom: 6 }}>טוען...</p>
        {phase !== 'loading' && (
          <>
            <p style={{ color: C.gray400, fontSize: 12, marginBottom: 14 }}>
              {phase === 'slow' ? 'הטעינה לוקחת יותר מהרגיל' : 'הטעינה נתקעה. נסה לרענן.'}
            </p>
            <button
              onClick={() => window.location.reload()}
              style={{ padding: '8px 22px', borderRadius: 10, background: C.primary, color: '#fff', fontWeight: 700, border: 'none', cursor: 'pointer', fontSize: 13 }}
            >
              רענן
            </button>
          </>
        )}
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    </div>
  );
};

/**
 * Hold page content until the persisted cache has finished restoring.
 *
 * The bug this fixes: while PersistQueryClientProvider restores, React Query
 * holds every query in `pending` with `fetchStatus: 'idle'`, so `isLoading` is
 * FALSE and `data` is undefined. Screens that gate their skeleton on isLoading
 * therefore fall straight through to their empty state, and a user who opens
 * the app offline is told "אין רכבים" / "אין מסמכים" — which reads as "the app
 * lost my data" at the exact moment the offline cache is about to prove
 * otherwise. It affects 14+ screens.
 *
 * Gating here fixes all of them in one place instead of auditing every screen's
 * loading condition. The cost is showing the house spinner for the length of a
 * single IndexedDB read (raced to 2.5s in query-persister.js) instead of a
 * wrong empty state, so there is no real trade to make.
 *
 * Two deliberate scoping decisions:
 *   - It wraps ONLY the routed pages, never `/`. That route renders RootGate,
 *     whose whole purpose is a synchronous redirect decision that avoids the
 *     login-screen flash on cold launch (see the comment on the `/` route);
 *     delaying it would reintroduce that bug.
 *   - It renders LoadingSpinner, NOT SuspenseFallback. The Suspense fallback
 *     hard-reloads the WebView after 8s to escape WKWebView's stuck
 *     module-loader, which is the right recovery for a missing chunk and quite
 *     wrong for a cache read — a slow restore must never trigger a reload.
 */
const RestoreGate = ({ children }) => {
  const isRestoring = useIsRestoring();
  const marketing = typeof window !== 'undefined'
    && (window.location.pathname === '/website' || window.location.pathname.startsWith('/website/'));
  // Marketing HTML is already on screen. A cache-restore spinner here would
  // blank the prerendered H1/hero, which is the flash this gate must not cause.
  if (marketing) return children;
  return isRestoring ? <LoadingSpinner /> : children;
};

const LayoutWrapper = ({ children, currentPageName }) => {
  return Layout ? (
    <Layout currentPageName={currentPageName}>
      <React.Suspense fallback={<SuspenseFallback />}>
        {children}
      </React.Suspense>
    </Layout>
  ) : (
    <React.Suspense fallback={<SuspenseFallback />}>
      {children}
    </React.Suspense>
  );
};

// Detect the "stale chunk" error thrown when the browser tries to load
// a lazy module whose hash changed (new deploy landed / Vite HMR
// regenerated the module). The fix is a hard reload — the old bundle
// references the old chunk, the new bundle will resolve correctly.
const STALE_CHUNK_RE = /Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError|error loading dynamically imported module/i;
// Time to suppress retry-on-reload after we just attempted one. If a
// reload happens AND the chunk still fails 30s later, something else
// is genuinely broken (CDN outage, persistent network problem) — at
// that point we stop auto-reloading and show the manual recovery UI.
// 30s is enough to cover normal redeploy + edge-cache propagation.
const STALE_RELOAD_TTL_MS = 30 * 1000;

//  Error Boundary. catches unhandled renders / throws
class AppErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { hasError: false, errorMsg: '', isStaleChunk: false }; }
  static getDerivedStateFromError(err) {
    const msg = err?.message || String(err);
    const isStaleChunk = STALE_CHUNK_RE.test(msg);
    // For stale-chunk errors we render a calm "מתעדכן..." overlay
    // instead of the alarming "משהו השתבש" screen, since the
    // followup auto-reload almost always fixes it transparently.
    return { hasError: true, errorMsg: msg, isStaleChunk };
  }
  componentDidCatch(err, info) {
    console.error('AppErrorBoundary caught:', err, info?.componentStack);

    // Stale-chunk errors after a deploy: auto-reload, but with a TTL
    // guard so we don't loop forever if something else is persistently
    // broken. Old code stored a permanent session flag, so a single
    // failed reload would block ALL subsequent auto-fixes for the
    // entire session — exactly the case the user reported.
    if (STALE_CHUNK_RE.test(err?.message || '')) {
      try {
        const lastAt = Number(sessionStorage.getItem('cr:stale-chunk-reload-at') || 0);
        const since = Date.now() - lastAt;
        if (since > STALE_RELOAD_TTL_MS) {
          sessionStorage.setItem('cr:stale-chunk-reload-at', String(Date.now()));
          window.location.reload();
          return;
        }
        // Just reloaded < 30s ago and still hit it — fall through to
        // the manual-retry UI. setState here keeps the user from
        // staring at the "מתעדכן..." screen forever; we promote the
        // recovery affordance to "lol something's wrong, click here".
        this.setState({ isStaleChunk: false });
      } catch {}
    }

    // Send to crashReporter so the Admin → Bugs tab + app_errors table
    // see it too. Dynamic import so the reporter doesn't inflate the
    // critical path; fire-and-forget (it already swallows its own errors).
    import('./lib/crashReporter.js')
      .then(m => m.reportError('react_render', err, { stack: info?.componentStack }))
      .catch(() => {});
  }
  render() {
    if (this.state.hasError) {
      // Stale-chunk auto-recovery view. No alarming "משהו השתבש".
      // The reload triggered in componentDidCatch will replace this
      // screen within a beat; if for some reason it doesn't (rare),
      // the manual button is still here.
      if (this.state.isStaleChunk) {
        return (
          <div dir="rtl" style={{ padding: 40, textAlign: 'center', fontFamily: 'system-ui', minHeight: '60vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ width: 44, height: 44, border: `3px solid ${C.border}`, borderTopColor: C.primary, borderRadius: '50%', animation: 'spin 0.8s linear infinite', marginBottom: 20 }} />
            <p style={{ fontSize: 16, fontWeight: 700, color: C.gray800, marginBottom: 6 }}>מעדכן לגרסה חדשה...</p>
            <p style={{ fontSize: 13, color: C.gray500 }}>שנייה אחת</p>
            <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
          </div>
        );
      }
      return (
        <div dir="rtl" style={{ padding: 40, textAlign: 'center', fontFamily: 'system-ui' }}>
          <h2 style={{ fontSize: 22, fontWeight: 700, marginBottom: 12 }}>משהו השתבש 😕</h2>
          <p style={{ color: '#666', marginBottom: 8 }}>נסה לרענן את הדף</p>
          {this.state.errorMsg && (
            <p style={{ color: C.error, fontSize: 11, marginBottom: 16, direction: 'ltr', maxWidth: 300, margin: '0 auto 16px', wordBreak: 'break-all' }}>
              {this.state.errorMsg}
            </p>
          )}
          <button onClick={() => { this.setState({ hasError: false }); window.location.reload(); }}
            style={{ padding: '10px 28px', borderRadius: 12, background: C.primary, color: '#fff', fontWeight: 700, border: 'none', cursor: 'pointer' }}>
            רענן
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function App() {
  // Diagnostic escape-hatch route. Rendered BEFORE every provider, gate
  // and router so it's reachable even when GuestProvider/AppUpdateGate/
  // Router are jammed. The boot watchdog in main.jsx links here when
  // it fires — the user can read the persisted boot-stage timeline
  // without depending on anything async.
  // /boot-debug is a diagnostic escape hatch — it shows the persisted
  // boot-stage timeline, env-validator snapshot (lengths, masked
  // secrets) and last error messages. Gated on PROD builds: only
  // accessible when running a dev build OR when the user has flipped
  // a sessionStorage flag (`cr_debug=1`) — useful for letting one
  // production user diagnose their own jam without leaving the
  // page open to crawlers / anonymous visitors.
  if (typeof window !== 'undefined' && window.location?.pathname === '/boot-debug') {
    const debugAllowed = import.meta.env.DEV
      || (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('cr_debug') === '1');
    if (debugAllowed) {
      return (
        <div>
          <AppErrorBoundary>
            <BootDebug />
          </AppErrorBoundary>
        </div>
      );
    }
    // Fall through to the normal app render — the route resolver will
    // 404 it because /boot-debug isn't in PAGES.
  }

  return (
    <div>
      <AppErrorBoundary>
        {/* PersistQueryClientProvider = QueryClientProvider + an async restore
            of the last cache snapshot from IndexedDB, which is what makes reads
            work with no signal. It renders children IMMEDIATELY and hydrates in
            the background, so it cannot delay first paint or the auth watchdog
            in main.jsx — a hard requirement given the app's history of
            splash-forever bugs on iOS. See docs/offline-architecture-spec.md §4. */}
        <PersistQueryClientProvider
          client={queryClientInstance}
          persistOptions={{
            persister: idbPersister,
            maxAge: PERSIST_MAX_AGE,
            // Every release bumps package.json's version (mandated by the
            // production gates), so this discards the previous build's cache
            // automatically. That protects against a query's row shape
            // changing under a snapshot written by an older build.
            buster: typeof __APP_VERSION__ !== 'undefined' ? String(__APP_VERSION__) : 'dev',
            dehydrateOptions: { shouldDehydrateQuery, shouldDehydrateMutation },
          }}
        >
          {/* AppUpdateGate sits high in the tree so it can hide the
              entire app if the installed native version is below the
              server-defined minimum. It's wrapped in QueryClientProvider
              alone (no Router needed) because it doesn't navigate. The
              gate fails open on any error / missing config — production
              traffic never breaks because of this check. */}
          <AppUpdateGate>
          <Router>
            <NavigationTracker />
            <PinGate>
            <Routes>
              {/* The `/` route used to render <MainPage /> = AuthPage,
                  which caused a visible flash of the login screen on
                  every refresh / cold app launch for already-signed-in
                  users — AuthPage's loading spinner + 3s bypass timer
                  showed before the auto-redirect useEffect kicked in.
                  RootGate replaces that with a synchronous router
                  decision: if a Supabase session token sits in
                  localStorage, navigate straight to /Dashboard (or the
                  remembered last route) without ever mounting AuthPage.
                  If no token is found, it falls through to AuthPage as
                  before. See src/components/shared/RootGate.jsx. */}
              <Route path="/" element={
                <LayoutWrapper currentPageName={mainPageKey}>
                  <RootGate />
                </LayoutWrapper>
              } />
              {Object.entries(Pages).map(([path, Page]) => (
                <Route
                  key={path}
                  path={`/${path}`}
                  element={
                    <LayoutWrapper currentPageName={path}>
                      <PageErrorBoundary routeName={path}>
                        {/* Admin pages stay closed while an admin is viewing
                            a customer's account. Layout hides the nav, but a
                            hidden link is not a guard — /AdminHome was fully
                            reachable by URL mid-session. */}
                        <ViewAsRouteGuard routeName={path}>
                          <RestoreGate>
                            <Page />
                          </RestoreGate>
                        </ViewAsRouteGuard>
                      </PageErrorBoundary>
                    </LayoutWrapper>
                  }
                />
              ))}
              <Route path="*" element={
                <LayoutWrapper currentPageName="NotFound">
                  <PageNotFound />
                </LayoutWrapper>
              } />
            </Routes>
            </PinGate>
          </Router>
          </AppUpdateGate>
        </PersistQueryClientProvider>
      </AppErrorBoundary>
      {/* sonner is the ONLY toast renderer — the old shadcn Toaster was
          mounted but received no toasts (every caller uses sonner's toast())
          so it was pure dead code + 3 unused npm deps. */}
      {/* offset pushes top-center toasts BELOW the fixed mobile top bar
          (Layout.jsx, z-9998) — otherwise every toast (success, the
          "כבר קיים" duplicate notice, errors) rendered hidden behind it on
          the app / mobile, while desktop (no top bar) showed them fine.
          var(--inset-top) is the Android-injected / iOS safe-area top inset;
          +60px clears the white app-bar row below it. */}
      <SonnerToaster
        position="top-center"
        dir="rtl"
        richColors
        theme="light"
        offset="calc(var(--inset-top, env(safe-area-inset-top, 0px)) + 60px)"
      />
      {/* ReportBugDialog mounts OUTSIDE every route boundary so it stays
          renderable when a route is in error state. Opened from anywhere
          via the cr:open-report-bug window event (see openReportBugDialog). */}
      <ReportBugDialog />
    </div>
  )
}

export default App
