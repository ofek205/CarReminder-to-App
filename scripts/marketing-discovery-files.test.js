/**
 * Production robots.txt now carries Content Signals, and llms.txt is
 * written only when the same origin switch that opens crawling is on.
 * Preview builds must keep Disallow: / and must not emit llms.txt.
 */
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { writeMarketingDiscoveryFiles } from './marketing-prerender.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const ORIGIN = 'https://car-reminder.app';
const APPROVED_LLMS = `# Car Reminder

> אפליקציה לניהול רכב, אופנוע, משאית וכלי שיט: תזכורות לטסט, לביטוח ולטיפולים, ומסמכים והוצאות שנשמרים לצד כל כלי. באתר אפשר גם לבדוק רכב לפי מספר רישוי.

אתר: https://car-reminder.app/website
App Store: https://apps.apple.com/app/carreminder/id6764073107
Google Play: https://play.google.com/store/apps/details?id=com.carreminder.app

## עמודים
- [ניהול רכב, אופנוע וכלי שיט: תזכורות](https://car-reminder.app/website): תזכורות לטסט, לביטוח ולטיפולים, ומסמכים והוצאות שנשמרים לצד כל כלי: רכב, אופנוע, משאית או כלי שיט. אפשר גם לבדוק רכב לפי מספר רישוי.
- [ניהול צי רכב, נהגים ומשימות לעסקים](https://car-reminder.app/website/business): מרכזים את רכבי העסק, מחברים נהגים ומקצים משימות לפי תפקיד, ועוקבים אחרי הוצאות ופעילות. פתיחת חשבון עסקי כפופה לבקשה ואישור.
- [ניהול אופנועי שטח, טרקטורונים ורכבי שטח](https://car-reminder.app/website/offroad): מתעדים שעות מנוע או קילומטרים, שומרים טיפולים ומרכזים את המסמכים של כל כלי. מתאים גם לאנדורו, מוטוקרוס, RZR ומיול.
- [ניהול צי משאיות, נהגים ומסמכי רכב](https://car-reminder.app/website/trucks): מרכזים משאיות, נהגים, משימות, הוצאות ומועדי רישוי בחשבון עסקי. לכל משאית נשמר תיק עם הפרטים, המסמכים והטיפולים שלה.
- [ניהול טרקטורים וכלי צמ״ה לפי שעות מנוע](https://car-reminder.app/website/heavy-equipment): תיק לכל טרקטור, מחפר, שופל או מלגזה: שעות מנוע, מסמכים, מועדים ותוקף תסקיר בשדות שמתאימים לכלי ולא בשדות של רכב פרטי.
- [ניהול רכבי אספנות ותיעוד טיפולים ושיקום](https://car-reminder.app/website/classic-cars): שומרים את מסמכי הרכב, המועדים, הקבלות והטיפולים בתיק מסודר. האפליקציה מבחינה בין סוג רכב אספנות לבין רכב ותיק שלא רשום כך.
- [בדיקת רכב שהורד מהכביש ורכב לא פעיל](https://car-reminder.app/website/inactive-vehicles): בדיקת הרכב יכולה להציג מידע ממקורות של רכבים לא פעילים, כולל סטטוס ותאריך ביטול כאשר הם זמינים. התוצאה היא מידע לבדיקה, לא אישור לחזרה לכביש.
- [אפליקציה חינמית לתזכורת ילדים ברכב](https://car-reminder.app/website/child-in-car-reminder): מחפשים כלי חינמי שעוזר לצמצם את הסיכון לשכחת ילדים ברכב? הכירו את התזכורת של Car Reminder, שפועלת בסיום נסיעה ללא התקנת ציוד נוסף.
- [מסמכי רכב, קבלות ומעקב הוצאות](https://car-reminder.app/website/documents): רישיון, ביטוח, קבלות וטיפולים נשמרים תחת הרכב שאליו הם שייכים, עם שם ותאריך. כך אפשר לחזור למסמך העדכני בלי לחפש בין קבצים.
- [ניהול כלי שיט: כושר שיט וציוד בטיחות](https://car-reminder.app/website/vessels): לאופנוע ים, לסירת מנוע וליאכטה מפרשית יש מועדים וצרכים משלהם. Car Reminder מרכזת את תוקף כושר השיט והביטוח, ציוד הבטיחות, התחזוקה ורשימות הבדיקה לצד כל כלי.
- [בדיקת רכב לפי מספר רישוי בחינם](https://car-reminder.app/website/vehicle-lookup): בדקו רכב לפי מספר רישוי וקבלו פרטי זיהוי, שנת ייצור ומפרט מהמקורות הזמינים. אפשר להוריד את התוצאה כקובץ PDF ולהמשיך באפליקציה עם תזכורות לטסט ולביטוח.
- [תזכורת טסט וביטוח רכב](https://car-reminder.app/website/test-insurance-reminders): אל תפספסו טסט, ביטוח או טיפול. Car Reminder מרכזת את המועדים והמסמכים של הרכב, האופנוע וכלי השיט ומזכירה לפני הזמן, באייפון ובאנדרואיד.

## מדריכים
- [שעות מנוע או קילומטרים בכלי שטח](https://car-reminder.app/website/guides/engine-hours): בחרו את מדד השימוש שבו אתם עוקבים אחרי הכלי. ב־Car Reminder אפשר להחליף בין קילומטרים לשעות מנוע בקטגוריית כלי שטח.
- [איך מרכזים רישיונות ותסקירים של ציוד הנדסי?](https://car-reminder.app/website/guides/equipment-documents): פותחים תיק לכל כלי, שומרים כל מסמך עם תיאור ברור ומזינים את התוקף בשדה המתאים. בודקים בנפרד מה נדרש לכלי ולשימוש שלו.
- [רכב אספנות, מיושן או לא פעיל: ההבדל](https://car-reminder.app/website/guides/collector-status): אלה מונחים שעוסקים בסיווג ובמצב הרישוי, ואינם מילים נרדפות. לפני עדכון באפליקציה בודקים מה רשום ברישיון ובמקור הרשמי.
- [מתי הטסט של הרכב ואיך מגדירים תזכורת?](https://car-reminder.app/website/guides/test-reminder): את מועד חידוש רישיון הרכב בודקים ברישיון העדכני או באזור האישי הממשלתי. לאחר מכן אפשר לשמור אותו באפליקציה ולהגדיר תזכורת.
- [איך מסדרים את מסמכי הרכב?](https://car-reminder.app/website/guides/vehicle-documents): שומרים את הרישיון, הביטוח וקבלות הטיפולים תחת הרכב המתאים, עם שם ברור ותאריך. כך קל למצוא את המסמך העדכני כשצריך אותו.
- [איך מנהלים מעקב טיפולים והוצאות רכב?](https://car-reminder.app/website/guides/maintenance-log): לכל טיפול כדאי לרשום תאריך, קילומטראז׳, מה בוצע וכמה שילמתם. קבלה שמצורפת לרישום מאפשרת לבדוק את הפרטים גם חודשים אחר כך.
- [מה אפשר לדעת מבדיקת רכב לפי מספר רישוי?](https://car-reminder.app/website/guides/plate-check): הבדיקה מציגה פרטים שנמצאו במקורות המידע הזמינים, כמו יצרן, דגם, שנת ייצור ונתוני רישוי. היקף המידע משתנה מרכב לרכב.
- [מה כדאי לרכז בתיק של כלי שיט?](https://car-reminder.app/website/guides/vessel-records): מסמכים, מועדים, תיעוד טיפולים ושעות מנוע עוזרים לשמור על רצף מידע לאורך השימוש בכלי השיט, גם כמה עונות אחרי שהעבודה בוצעה.

## מידע נוסף
- [הצהרת נגישות](https://car-reminder.app/website/accessibility): הצהרת הנגישות של Car Reminder: מה כבר מונגש באתר ובאפליקציה לפי תקן ישראלי 5568 ברמה AA, אילו מגבלות ידועות לנו, ואיך פונים אלינו בנושא נגישות.
- [מדיניות פרטיות](https://car-reminder.app/privacy-policy.html)
`;

const temps = [];
afterEach(async () => {
  await Promise.all(temps.splice(0).map(dir => fs.rm(dir, { recursive: true, force: true })));
});

async function tempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cr-discovery-'));
  temps.push(dir);
  return dir;
}

describe('marketing discovery files', () => {
  it('keeps the checked-in llms.txt source identical to the approved text', async () => {
    const source = await fs.readFile(path.join(ROOT, 'scripts/llms.txt.source'), 'utf8');
    expect(source).toBe(APPROVED_LLMS);
    expect(source.endsWith('\n')).toBe(true);
  });

  it('does not ship llms.txt from public/, which preview builds copy as-is', async () => {
    await expect(fs.access(path.join(ROOT, 'public/llms.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('writes Content Signals and the approved llms.txt in production output', async () => {
    const output = await tempDir();
    await writeMarketingDiscoveryFiles(output, ORIGIN, ROOT);
    const robots = await fs.readFile(path.join(output, 'robots.txt'), 'utf8');
    expect(robots).toBe(
      `User-agent: *\nAllow: /\nContent-Signal: search=yes, ai-input=yes, ai-train=no\n\nSitemap: ${ORIGIN}/website/sitemap.xml\n`,
    );
    expect(robots).toContain('Content-Signal: search=yes, ai-input=yes, ai-train=no');
    const llms = await fs.readFile(path.join(output, 'llms.txt'), 'utf8');
    expect(llms).toBe(APPROVED_LLMS);
  });

  it('writes Disallow: / and no llms.txt in preview output', async () => {
    const output = await tempDir();
    await writeMarketingDiscoveryFiles(output, undefined, ROOT);
    const robots = await fs.readFile(path.join(output, 'robots.txt'), 'utf8');
    expect(robots).toBe('User-agent: *\nDisallow: /\n');
    await expect(fs.access(path.join(output, 'llms.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
