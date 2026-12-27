/**
 * AppUpdateGate: full-screen gate that blocks the app when the
 * installed native version is older than the server-defined minimum.
 *
 * Wraps the rest of the app:
 *   <AppUpdateGate>
 *     <App />
 *   </AppUpdateGate>
 *
 * Behavior:
 *   Web              : never blocks (children render).
 *   Native, up-to-date : never blocks.
 *   Native, outdated : renders the gate; children stay hidden.
 *
 * The app is currently in closed beta on Google Play / TestFlight, so
 * a public store search won't surface it. The link still works for
 * users in the testing track (they get the update directly), and a
 * support fallback is offered for anyone outside the track who
 * needs a manual APK.
 */
import React from 'react';
import useAppUpdateGate from '@/hooks/useAppUpdateGate';
import ReleaseHighlightList from '@/components/shared/ReleaseHighlightList';
import {
  APP_UPDATE_GATE_COPY,
  storeOpenCta,
} from '@/lib/releasePopupCopy';
import { UPDATE_POPUP_FONT, UPDATE_POPUP_THEME as T } from '@/components/shared/updatePopupTheme';

const ANDROID_STORE_URL =
  'https://play.google.com/store/apps/details?id=com.carreminder.app';
const IOS_STORE_URL =
  'https://apps.apple.com/app/carreminder/id6764073107';
const SUPPORT_URL =
  'mailto:support@car-reminder.app?subject=%D7%91%D7%A7%D7%A9%D7%AA%20%D7%92%D7%A8%D7%A1%D7%94%20%D7%A2%D7%93%D7%9B%D7%A0%D7%99%D7%AA';

export function AppUpdateGateScreen({ currentVersion, minVersion, platform }) {
  const storeUrl = platform === 'ios' ? IOS_STORE_URL : ANDROID_STORE_URL;
  const storeName = platform === 'ios' ? 'App Store' : 'Google Play';

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[10000] flex items-start justify-center overflow-y-auto px-4"
      style={{
        background: T.canvas,
        fontFamily: UPDATE_POPUP_FONT,
        paddingTop: 'max(16px, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(16px, env(safe-area-inset-bottom, 0px))',
      }}
    >
      <div
        className="max-w-sm w-full rounded-3xl overflow-hidden my-2"
        style={{
          background: T.card,
          boxShadow: '0 24px 48px -12px rgba(20,38,26,0.16)',
        }}
      >
        <div className="px-5 pt-6 pb-4" style={{ background: T.softGreen }}>
          <div className="flex justify-center">
            <div
              className="flex items-center justify-center"
              style={{
                width: 56,
                height: 56,
                borderRadius: 18,
                background: T.primary,
              }}
            >
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={T.primaryText} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
                <polyline points="21 3 21 8 16 8" />
              </svg>
            </div>
          </div>

          <h1
            className="text-2xl font-extrabold text-center mt-3"
            style={{ color: T.ink }}
          >
            {APP_UPDATE_GATE_COPY.title}
          </h1>
          <p
            className="text-sm text-center leading-relaxed mt-2"
            style={{ color: T.darkGreen }}
          >
            {APP_UPDATE_GATE_COPY.body}
          </p>
        </div>

        <div className="px-5 pt-4 pb-5">
          <div
            className="rounded-2xl p-3 mb-4 text-center"
            style={{
              background: T.canvas,
              border: `1px solid ${T.hairline}`,
            }}
          >
            <div className="flex items-center justify-around text-xs">
              <div>
                <p className="text-[12px] font-bold" style={{ color: T.secondary }}>
                  {APP_UPDATE_GATE_COPY.currentVersionLabel}
                </p>
                <p
                  className="font-extrabold tabular-nums mt-1"
                  style={{ color: T.ink, fontSize: '1.1rem' }}
                  dir="ltr"
                >
                  {currentVersion || APP_UPDATE_GATE_COPY.unknownVersion}
                </p>
              </div>
              <div className="h-8 w-px" style={{ background: T.hairline }} />
              <div>
                <p className="text-[12px] font-bold" style={{ color: T.secondary }}>
                  {APP_UPDATE_GATE_COPY.minVersionLabel}
                </p>
                <p
                  className="font-extrabold tabular-nums mt-1"
                  style={{ color: T.primary, fontSize: '1.1rem' }}
                  dir="ltr"
                >
                  {minVersion || APP_UPDATE_GATE_COPY.unknownVersion}
                </p>
              </div>
            </div>
          </div>

          <ReleaseHighlightList />

          <div
            className="rounded-2xl p-3 mt-4 text-[13px] leading-relaxed"
            style={{
              background: T.yellow,
              color: T.ink,
            }}
          >
            {APP_UPDATE_GATE_COPY.betaNotice}
          </div>

          <a
            href={storeUrl}
            data-link-location="app_update_gate"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center mt-4 rounded-2xl font-bold text-center"
            style={{
              minHeight: 48,
              height: 52,
              background: T.primary,
              color: T.primaryText,
              fontSize: 16,
            }}
          >
            {storeOpenCta(storeName)}
          </a>

          <a
            href={SUPPORT_URL}
            className="flex items-center justify-center mt-3 rounded-2xl text-center text-sm font-bold"
            style={{
              minHeight: 44,
              height: 48,
              background: T.softGreen,
              color: T.darkGreen,
            }}
          >
            {APP_UPDATE_GATE_COPY.supportCta}
          </a>
        </div>
      </div>
    </div>
  );
}

export default function AppUpdateGate({ children }) {
  const { checked, needsUpdate, currentVersion, minVersion, platform } = useAppUpdateGate();

  if (!checked || !needsUpdate) return children;

  return (
    <AppUpdateGateScreen
      currentVersion={currentVersion}
      minVersion={minVersion}
      platform={platform}
    />
  );
}
