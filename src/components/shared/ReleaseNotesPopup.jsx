import React from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import * as VisuallyHidden from '@radix-ui/react-visually-hidden';
import { Sparkles, X } from 'lucide-react';
import ReleaseHighlightList from '@/components/shared/ReleaseHighlightList';
import { WHATS_NEW_COPY } from '@/lib/releasePopupCopy';
import { UPDATE_POPUP_FONT, UPDATE_POPUP_THEME as T } from '@/components/shared/updatePopupTheme';

/**
 * ReleaseNotesPopup: renders the admin-published "what's new" announcement.
 *
 * Triggering and once-per-user dedup live in useReleaseAnnouncement. This
 * dialog is presentational. onClose marks the announcement seen.
 *
 * The four release-wave highlights always appear when the popup opens.
 * Admin title overrides the default heading. Admin body, when present,
 * is shown as extra notes under the highlights.
 */
export default function ReleaseNotesPopup({ open, title, body, onClose }) {
  const heading = (title && title.trim()) ? title.trim() : WHATS_NEW_COPY.defaultTitle;
  const extraNotes = (body && body.trim()) ? body.trim() : '';

  if (!body) return null;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose?.(); }}>
      <DialogContent
        dir="rtl"
        className="max-w-md w-[calc(100vw-32px)] max-h-[90vh] p-0 overflow-y-auto overflow-x-hidden rounded-3xl border-0 shadow-2xl [&>button]:hidden"
        style={{
          background: T.card,
          boxShadow: '0 24px 48px -12px rgba(20,38,26,0.22)',
          fontFamily: UPDATE_POPUP_FONT,
        }}
      >
        <VisuallyHidden.Root>
          <DialogTitle>{heading}</DialogTitle>
        </VisuallyHidden.Root>

        <div
          className="relative overflow-hidden"
          style={{ background: T.softGreen, padding: '20px 20px 18px' }}
        >
          <button
            type="button"
            onClick={() => onClose?.()}
            aria-label={WHATS_NEW_COPY.closeAria}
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
              <Sparkles className="w-7 h-7" color={T.primaryText} strokeWidth={2} />
            </div>
          </div>

          <p
            className="text-center mt-3 text-[13px] font-bold"
            style={{ color: T.darkGreen }}
          >
            {WHATS_NEW_COPY.eyebrow}
          </p>
          <h2
            className="text-center mt-1.5 text-2xl font-bold leading-tight px-12"
            style={{ color: T.ink }}
          >
            {heading}
          </h2>
        </div>

        <div className="px-5 pt-4 pb-5" style={{ background: T.card }}>
          <p
            className="text-[15px] leading-relaxed text-center mb-4"
            style={{ color: T.secondary }}
          >
            {WHATS_NEW_COPY.intro}
          </p>

          <ReleaseHighlightList />

          {extraNotes && extraNotes !== WHATS_NEW_COPY.intro && (
            <div
              className="mt-4 rounded-2xl px-4 py-3"
              style={{ background: T.canvas, border: `1px solid ${T.hairline}` }}
            >
              <p className="text-[13px] font-bold mb-1" style={{ color: T.darkGreen }}>
                {WHATS_NEW_COPY.extraNotesLabel}
              </p>
              <p
                className="text-[14px] leading-relaxed whitespace-pre-line"
                style={{ color: T.ink }}
              >
                {extraNotes}
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={() => onClose?.()}
            className="w-full font-bold transition-all active:translate-y-px"
            style={{
              height: 52,
              minHeight: 44,
              borderRadius: 16,
              background: T.primary,
              color: T.primaryText,
              fontSize: 16,
              marginTop: 20,
            }}
          >
            {WHATS_NEW_COPY.cta}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
