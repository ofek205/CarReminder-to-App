import React, { useEffect, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import useUpdateAvailable, { snoozeUpdateBanner } from '@/hooks/useUpdateAvailable';
import ReleaseHighlightList from '@/components/shared/ReleaseHighlightList';
import {
  UPDATE_AVAILABLE_COPY,
  storeUpdateCta,
} from '@/lib/releasePopupCopy';
import { UPDATE_POPUP_FONT, UPDATE_POPUP_THEME as T } from '@/components/shared/updatePopupTheme';

/**
 * UpdateAvailableBanner: centered popup telling native users a newer
 * version is available in the store.
 *
 * Sister to AppUpdateGate. AppUpdateGate is the hard full-screen
 * block when the installed version is below `*_min_version`. This
 * popup is the soft nudge when the installed version is below
 * `*_latest_version`. Admin-controlled remotely, dismissible,
 * snoozable.
 *
 * UX:
 *   Placement     : centered modal with backdrop overlay
 *   First show    : 2.5s after boot (handled in the hook)
 *   Snooze        : 3 days after dismissal
 *   Re-show       : only on wall-clock snooze expiry
 *   Visual weight : prominent, dismissible (not a hard block)
 *   Web           : never renders (useUpdateAvailable returns
 *                   show:false on Capacitor.isNative === false)
 */
export function UpdateAvailableDialog({
  currentVersion,
  latestVersion,
  storeUrl: _storeUrl,
  platform,
  onSnooze,
  onUpdate,
  animIn = true,
}) {
  const storeName = platform === 'ios' ? 'App Store' : 'Google Play';

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label={UPDATE_AVAILABLE_COPY.ariaLabel}
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4"
      style={{
        background: animIn ? T.overlay : 'rgba(20, 38, 26, 0)',
        transition: 'background 300ms ease-out',
        fontFamily: UPDATE_POPUP_FONT,
      }}
      onClick={onSnooze}
    >
      <div
        className="max-w-sm w-full"
        style={{
          maxHeight: 'calc(100dvh - 24px)',
          transform: animIn ? 'scale(1) translateY(0)' : 'scale(0.92) translateY(24px)',
          opacity: animIn ? 1 : 0,
          transition: animIn
            ? 'transform 350ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 300ms ease-out'
            : 'transform 200ms ease-in, opacity 200ms ease-in',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="rounded-3xl overflow-hidden flex flex-col"
          style={{
            background: T.card,
            boxShadow: '0 24px 48px -12px rgba(20,38,26,0.22)',
            maxHeight: 'calc(100dvh - 24px)',
          }}
        >
          <div className="relative px-5 pt-5 pb-4" style={{ background: T.softGreen }}>
            <button
              type="button"
              onClick={onSnooze}
              aria-label={UPDATE_AVAILABLE_COPY.closeAria}
              className="absolute top-3 end-3 flex items-center justify-center rounded-xl"
              style={{
                width: 44,
                height: 44,
                background: T.card,
                color: T.ink,
                border: `1px solid ${T.hairline}`,
              }}
            >
              <X className="w-5 h-5" strokeWidth={2.2} />
            </button>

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
                <Sparkles size={28} strokeWidth={2.2} color={T.primaryText} />
              </div>
            </div>

            <p
              className="text-center mt-3 text-[13px] font-bold"
              style={{ color: T.darkGreen }}
            >
              {UPDATE_AVAILABLE_COPY.eyebrow}
            </p>
            <h2
              className="text-xl font-extrabold text-center mt-1 px-10"
              style={{ color: T.ink }}
            >
              {UPDATE_AVAILABLE_COPY.title}
            </h2>
            <p
              className="text-sm text-center leading-relaxed mt-2 px-2"
              style={{ color: T.darkGreen }}
            >
              {UPDATE_AVAILABLE_COPY.subtitle}
            </p>
          </div>

          <div className="px-5 pt-4 overflow-y-auto">
            {latestVersion && currentVersion && (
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
                      {UPDATE_AVAILABLE_COPY.currentVersionLabel}
                    </p>
                    <p
                      className="font-extrabold tabular-nums mt-1"
                      style={{ color: T.ink, fontSize: '1rem' }}
                      dir="ltr"
                    >
                      {currentVersion}
                    </p>
                  </div>
                  <div
                    className="text-[12px] font-bold px-2 py-1 rounded-full"
                    style={{ background: T.yellow, color: T.ink }}
                  >
                    חדש
                  </div>
                  <div>
                    <p className="text-[12px] font-bold" style={{ color: T.secondary }}>
                      {UPDATE_AVAILABLE_COPY.latestVersionLabel}
                    </p>
                    <p
                      className="font-extrabold tabular-nums mt-1"
                      style={{ color: T.primary, fontSize: '1rem' }}
                      dir="ltr"
                    >
                      {latestVersion}
                    </p>
                  </div>
                </div>
              </div>
            )}

            <ReleaseHighlightList />
          </div>

          <div className="px-5 pt-3 pb-5" style={{ background: T.card }}>
            <button
              type="button"
              onClick={onUpdate}
              className="w-full rounded-2xl font-bold text-center transition-all active:scale-[0.98]"
              style={{
                minHeight: 48,
                height: 52,
                background: T.primary,
                color: T.primaryText,
                fontSize: 16,
              }}
            >
              {storeUpdateCta(storeName)}
            </button>

            <button
              type="button"
              onClick={onSnooze}
              className="w-full mt-2 rounded-2xl text-center text-sm font-bold"
              style={{
                minHeight: 44,
                height: 48,
                color: T.darkGreen,
                background: T.softGreen,
              }}
            >
              {UPDATE_AVAILABLE_COPY.dismiss}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function UpdateAvailableBanner() {
  const { show, currentVersion, latestVersion, storeUrl, platform } = useUpdateAvailable();

  const [visible, setVisible] = useState(false);
  const [animIn, setAnimIn] = useState(false);

  useEffect(() => {
    if (show) {
      setVisible(true);
      requestAnimationFrame(() => requestAnimationFrame(() => setAnimIn(true)));
    } else {
      setAnimIn(false);
      const t = setTimeout(() => setVisible(false), 250);
      return () => clearTimeout(t);
    }
  }, [show]);

  if (!visible) return null;

  const closeWithAnimation = () => {
    setAnimIn(false);
    setTimeout(() => setVisible(false), 250);
  };

  const handleSnooze = () => {
    snoozeUpdateBanner();
    closeWithAnimation();
  };

  const handleUpdate = () => {
    snoozeUpdateBanner();
    try {
      window.open(storeUrl, '_blank', 'noopener,noreferrer');
    } catch {
      window.location.href = storeUrl;
    }
    closeWithAnimation();
  };

  return (
    <UpdateAvailableDialog
      currentVersion={currentVersion}
      latestVersion={latestVersion}
      storeUrl={storeUrl}
      platform={platform}
      onSnooze={handleSnooze}
      onUpdate={handleUpdate}
      animIn={animIn}
    />
  );
}
