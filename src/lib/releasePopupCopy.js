/**
 * Copy and highlight list for the in-app update surfaces:
 *   • UpdateAvailableBanner  (soft "new version in the store" nudge)
 *   • ReleaseNotesPopup      ("what's new" after an admin publishes)
 *   • AppUpdateGate          (hard block below min version)
 *
 * This file is copy only. It does not read or write app_config, does not
 * compare versions, and does not decide when a popup appears. Live
 * triggers stay in the existing hooks and in the admin Versions tab.
 *
 * Punctuation: Hebrew strings here must not contain em-dashes or en-dashes.
 * Content: no paid plans, subscriptions, or pricing.
 */

export const RELEASE_HIGHLIGHTS = [
  {
    id: 'design',
    title: 'עיצוב רענן וקריא יותר',
    body: 'מסכים נקיים, טקסט ברור וכפתורים נוחים ללחיצה.',
  },
  {
    id: 'navigation',
    title: 'מעבר חלק בין מסכים',
    body: 'עוברים מהר יותר בין המסכים, בלי תקיעות.',
  },
  {
    id: 'lookup',
    title: 'פרטי רכב מדויקים יותר',
    body: 'שליפה מדויקת יותר לפי מספר הרישוי.',
  },
  {
    id: 'reminders',
    title: 'ימים ותזכורות מדויקים יותר',
    body: 'חישוב ימים מדויק יותר, והודעות ברורות בעברית.',
  },
];

export const UPDATE_AVAILABLE_COPY = {
  ariaLabel: 'יש גרסה חדשה',
  eyebrow: 'עדכון זמין',
  title: 'יש גרסה חדשה',
  subtitle: 'עדכון קצר, והאפליקציה מרגישה נקייה, מהירה ומדויקת יותר.',
  currentVersionLabel: 'הגרסה שלך',
  latestVersionLabel: 'הגרסה החדשה',
  dismiss: 'אחר כך',
  closeAria: 'סגור את חלון העדכון',
};

export const WHATS_NEW_COPY = {
  eyebrow: 'מה חדש',
  defaultTitle: 'עדכון חדש כבר כאן',
  intro: 'שמחים שעדכנתם. הנה מה שמחכה לכם עכשיו.',
  extraNotesLabel: 'עוד בגרסה',
  cta: 'מעולה, ממשיכים',
  closeAria: 'סגור את חלון מה חדש',
};

export const APP_UPDATE_GATE_COPY = {
  title: 'צריך לעדכן כדי להמשיך',
  body: 'הגרסה במכשיר כבר לא נתמכת. עדכון קצר מחזיר אתכם לאפליקציה עם העיצוב החדש והשיפורים האחרונים.',
  currentVersionLabel: 'הגרסה שלך',
  minVersionLabel: 'הגרסה הנדרשת',
  unknownVersion: 'לא ידוע',
  betaNotice:
    'האפליקציה עדיין בשלב בדיקות סגורות. הקישור לחנות עובד למי שכבר רשום לבדיקות. אם החנות לא מציגה את האפליקציה, כתבו אלינו ונשלח קובץ התקנה.',
  supportCta: 'צרו קשר להתקנה ידנית',
};

export function storeUpdateCta(storeName) {
  return `עדכן ב-${storeName}`;
}

export function storeOpenCta(storeName) {
  return `פתח את ${storeName}`;
}

/** Flatten every user-facing string so tests can scan punctuation and bans. */
export function allReleasePopupStrings() {
  const highlightStrings = RELEASE_HIGHLIGHTS.flatMap((item) => [item.title, item.body]);
  return [
    ...highlightStrings,
    ...Object.values(UPDATE_AVAILABLE_COPY),
    ...Object.values(WHATS_NEW_COPY),
    ...Object.values(APP_UPDATE_GATE_COPY),
    storeUpdateCta('App Store'),
    storeUpdateCta('Google Play'),
    storeOpenCta('App Store'),
    storeOpenCta('Google Play'),
  ];
}
