import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, X } from 'lucide-react';
import useUpdateAvailable, { isUpdateBannerSnoozed, snoozeUpdateBanner } from '@/hooks/useUpdateAvailable';
import ReleaseHighlightList from '@/components/shared/ReleaseHighlightList';
import {
  UPDATE_AVAILABLE_COPY,
  storeUpdateCta,
} from '@/lib/releasePopupCopy';
import { UPDATE_POPUP_FONT, UPDATE_POPUP_THEME as T } from '@/components/shared/updatePopupTheme';

export const UPDATE_BANNER_ROOT_ATTR = 'data-update-available-banner';

/**
 * True when a Radix/app modal other than this banner is on screen.
 *
 * GuestWelcomePopup is a modal Dialog. While it is open, Radix sets
 * `document.body.style.pointerEvents = "none"` and re-enables pointer
 * events only on the dialog layer. UpdateAvailableBanner used to paint
 * above that dialog (z-10000 vs z-50) without opting back into pointer
 * events, so taps fell through to the guest welcome controls underneath.
 */
const OPEN_MODAL_SELECTOR = '[role="dialog"], [role="alertdialog"]';
const POPPER_WRAPPER_SELECTOR = '[data-radix-popper-content-wrapper]';

export function hasOpenAppModal(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc?.querySelectorAll) return false;
  const dialogs = doc.querySelectorAll(OPEN_MODAL_SELECTOR);
  for (const el of dialogs) {
    if (el.getAttribute?.(UPDATE_BANNER_ROOT_ATTR) === 'true') continue;
    if (el.getAttribute?.('data-state') === 'closed') continue;
    if (el.getAttribute?.('aria-hidden') === 'true') continue;
    // Radix PopoverContent also uses role="dialog", but it is not modal:
    // DateInput calendars live inside the popper wrapper and must not
    // hide or re-trigger the update banner.
    if (el.closest?.(POPPER_WRAPPER_SELECTOR)) continue;
    const role = el.getAttribute?.('role');
    if (role === 'alertdialog') return true;
    if (role === 'dialog') {
      // GuestWelcomePopup / dialog.jsx render Radix Dialog Content with
      // role="dialog" and data-state="open". This Radix version does not
      // set aria-modal="true", so requiring that attribute would miss the
      // guest welcome. Non-modal dialogs can still opt out explicitly.
      if (el.getAttribute?.('aria-modal') === 'false') continue;
      return true;
    }
  }
  return false;
}

/**
 * Radix restores body pointer-events when the last modal unmounts. If a
 * stacked overlay interrupted that cleanup, the iPhone session froze with
 * `pointer-events: none` still on body. Only clear it when no other modal
 * is open, so an actually-open dialog keeps its outside-click lock.
 */
export function restoreBodyPointerEventsIfStuck(doc = typeof document !== 'undefined' ? document : null) {
  try {
    if (!doc?.body) return;
    if (hasOpenAppModal(doc)) return;
    if (doc.body.style?.pointerEvents === 'none') {
      doc.body.style.pointerEvents = '';
    }
  } catch {
    // Restricted DOM: never throw from a dismiss handler.
  }
}

function useDeferForOpenModal(active) {
  const [blocked, setBlocked] = useState(() => Boolean(active && hasOpenAppModal()));

  useEffect(() => {
    if (!active) {
      setBlocked(false);
      return undefined;
    }

    const sync = () => {
      const next = hasOpenAppModal();
      setBlocked((prev) => (prev === next ? prev : next));
    };
    sync();

    let observer = null;
    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.body) {
      observer = new MutationObserver(sync);
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-state', 'aria-hidden', 'role', 'open'],
      });
    }

    return () => {
      observer?.disconnect();
    };
  }, [active]);

  return blocked;
}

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

  const stopLayerEvent = (e) => {
    e.stopPropagation();
  };

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label={UPDATE_AVAILABLE_COPY.ariaLabel}
      data-update-available-banner="true"
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4"
      style={{
        background: animIn ? T.overlay : 'rgba(20, 38, 26, 0)',
        transition: 'background 300ms ease-out',
        fontFamily: UPDATE_POPUP_FONT,
        pointerEvents: 'auto',
      }}
      onPointerDown={stopLayerEvent}
      onClick={(e) => {
        e.stopPropagation();
        onSnooze?.();
      }}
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
          pointerEvents: 'auto',
        }}
        onPointerDown={stopLayerEvent}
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
              onClick={(e) => {
                e.stopPropagation();
                onSnooze?.();
              }}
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
              onClick={(e) => {
                e.stopPropagation();
                onUpdate?.();
              }}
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
              onClick={(e) => {
                e.stopPropagation();
                onSnooze?.();
              }}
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
  const [dismissed, setDismissed] = useState(false);
  const eligible = Boolean(show && !dismissed && !isUpdateBannerSnoozed());
  const blockedByModal = useDeferForOpenModal(eligible);

  const [visible, setVisible] = useState(false);
  const [animIn, setAnimIn] = useState(false);

  useEffect(() => {
    if (eligible && !blockedByModal) {
      setVisible(true);
      requestAnimationFrame(() => requestAnimationFrame(() => setAnimIn(true)));
    } else {
      setAnimIn(false);
      const t = setTimeout(() => setVisible(false), 250);
      return () => clearTimeout(t);
    }
  }, [eligible, blockedByModal]);

  useEffect(() => () => {
    restoreBodyPointerEventsIfStuck();
  }, []);

  if (!visible) return null;

  const closeWithAnimation = () => {
    setAnimIn(false);
    setTimeout(() => {
      setVisible(false);
      restoreBodyPointerEventsIfStuck();
    }, 250);
  };

  const handleSnooze = () => {
    setDismissed(true);
    snoozeUpdateBanner();
    closeWithAnimation();
  };

  const handleUpdate = () => {
    setDismissed(true);
    snoozeUpdateBanner();
    try {
      window.open(storeUrl, '_blank', 'noopener,noreferrer');
    } catch {
      window.location.href = storeUrl;
    }
    closeWithAnimation();
  };

  const dialog = (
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

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(dialog, document.body);
  }
  return dialog;
}
