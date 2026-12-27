import React from 'react';
import { Palette, Zap, Search, Bell } from 'lucide-react';
import { RELEASE_HIGHLIGHTS } from '@/lib/releasePopupCopy';
import { UPDATE_POPUP_THEME as T } from '@/components/shared/updatePopupTheme';

const ICONS = {
  design: Palette,
  navigation: Zap,
  lookup: Search,
  reminders: Bell,
};

/**
 * The four release-wave highlights, shared by the update nudge and the
 * what's-new popup so both surfaces tell the same story.
 */
export default function ReleaseHighlightList({ items = RELEASE_HIGHLIGHTS }) {
  return (
    <ul className="m-0 p-0 list-none space-y-2" dir="rtl">
      {items.map((item) => {
        const Icon = ICONS[item.id] || Palette;
        return (
          <li
            key={item.id}
            className="flex items-start gap-3 rounded-2xl px-3 py-3"
            style={{ background: T.softGreen }}
          >
            <span
              className="flex items-center justify-center shrink-0"
              aria-hidden="true"
              style={{
                width: 44,
                height: 44,
                borderRadius: 14,
                background: T.primary,
              }}
            >
              <Icon className="w-5 h-5" color={T.primaryText} strokeWidth={2.2} />
            </span>
            <span className="flex-1 min-w-0 pt-0.5">
              <span
                className="block text-[15px] font-bold leading-snug"
                style={{ color: T.ink }}
              >
                {item.title}
              </span>
              <span
                className="block text-[13px] leading-relaxed mt-0.5"
                style={{ color: T.darkGreen }}
              >
                {item.body}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
