/**
 * Shared design tokens for the entire app.
 * Import: import { C, getTheme } from '@/lib/designTokens';
 *
 * For vehicle-specific theming:
 *   const T = getTheme(vehicle.vehicle_type);
 *   style={{ background: T.primary }}
 */

// ── Shared tokens: status + neutrals (theme-independent) ──
// Spread into every theme so `T.gray200` / `T.warnDark` etc. work
// regardless of the vehicle's theme.
const _shared = {
  // Neutrals (Tailwind gray scale for UI chrome)
  gray50:   '#F9FAFB',      // subtle bg
  grayBg:   '#FAFAFA',      // read-state / muted card bg
  gray100:  '#F3F4F6',      // light bg, hover
  gray200:  '#E5E7EB',      // border, divider
  gray300:  '#D1D5DB',      // disabled border
  gray400:  '#9CA3AF',      // placeholder, disabled text
  gray500:  '#5F6F63',      // secondary text (AA on white and canvas)
  gray700:  '#374151',      // strong secondary text
  gray800:  '#1F2937',      // near-black text

  // Error (red)
  error:      '#B3261E',
  errorDark:  '#8C1D18',     // text on error bg
  errorBg:    '#FDE7E5',     // danger bg
  errorLight: '#F8D0CD',     // badge/stripe bg
  errorBorder:'#F0B0AB',     // border

  // Warning (amber)
  warn:       '#7A5200',
  warnDark:   '#7A5200',     // text on warning bg
  warnMid:    '#7A5200',     // sub-labels on warn bg
  warnIcon:   '#F2C230',     // logo yellow, icon/accent
  warnBg:     '#FFF3D1',     // badge bg
  warnBorder: '#F0D48A',     // border
  warnSubtle: '#FFFBEB',     // amber-50, full-screen bg

  // Success (emerald)
  successBright: '#2E9E48',  // vivid brand, live badges / large surfaces
  successDark:   '#176B32',  // text on success bg
  successMid:    '#2E9E48',  // highlight
  successLight:  '#E3F2E6',  // badge bg
  successLighter:'#C5E0CB',  // softer
  successSubtle: '#F4F7F3',  // canvas, full-screen bg

  // Info (blue)
  info:       '#3B82F6',     // blue-500
  infoDark:   '#1E40AF',     // blue-800, text on info bg
  infoBg:     '#DBEAFE',     // blue-100, badge bg
  infoSubtle: '#EFF6FF',     // blue-50, full-screen bg

  // Accent: Orange
  orange:     '#EA580C',     // orange-600
  orangeBg:   '#FFF7ED',     // orange-50
};

//  Default theme (green. cars, motorcycles, trucks)
export const C = {
  ..._shared,

  // ── Core brand ────────────────────────────────────────
  bg:        '#F4F7F3',
  primary:   '#1F7A3A',
  accent:    '#1F7A3A',     // AA text/icons; vivid lives on brandVivid
  light:     '#E3F2E6',
  grad:      'linear-gradient(135deg, #0F3D22 0%, #1F7A3A 100%)',
  yellow:    '#F2C230',
  yellowSoft:'#FFF3D1',
  card:      '#FFFFFF',
  muted:     '#5F6F63',
  border:    '#C5E0CB',
  text:      '#14261A',

  // ── Brand green depths ────────────────────────────────
  primaryDark:  '#0F3D22',   // hero bg, drawer header
  brandVivid:   '#2E9E48',   // icons / large surfaces; not small white text
  greenVivid:   '#2E9E48',   // alias of brandVivid
  textAlt:      '#4B5D50',   // secondary green text (olive)
  mutedAlt:     '#5F6F63',   // secondary text, AA
  borderAlt:    '#B7C4BA',   // lighter sage border
  bgSubtle:     '#F4F7F3',   // canvas
  bgSage:       '#E3F2E6',   // sage divider / section bg

  // ── Success (green-branded override) ──────────────────
  success:   '#176B32',
  successBg: '#E3F2E6',

  // Neutral status
  neutral:   '#4B5D50',
  neutralBg: '#EEF1EE',

  // Legacy aliases (used by Dashboard inline C)
  green:     '#1F7A3A',
  greenDark: '#1F7A3A',
  greenLight:'#E3F2E6',
  greenGrad: 'linear-gradient(135deg, #0F3D22 0%, #1F7A3A 100%)',
};

//  Marine theme (teal. vessels / כלי שייט)
const marine = {
  ..._shared,
  bg:        '#FFFFFF',
  primary:   '#0C7B93',
  accent:    '#0E9AB2',
  light:     '#E0F7FA',
  grad:      'linear-gradient(135deg, #065A6E 0%, #0C7B93 100%)',
  yellow:    '#00BCD4',       // CTA in marine = cyan
  yellowSoft:'#E0F7FA',
  card:      '#FFFFFF',
  muted:     '#3D6570',
  border:    '#B2EBF2',
  text:      '#0A3D4D',
  // Marine-branded success overrides
  success:   '#0C7B93',
  successBg: '#E0F7FA',
  // Legacy aliases
  green:     '#0C7B93',
  greenDark: '#065A6E',
  greenLight:'#E0F7FA',
  greenGrad: 'linear-gradient(135deg, #065A6E 0%, #0C7B93 100%)',
};

//  Vessel detection 
const VESSEL_EXACT = new Set([
  'כלי שייט', 'מפרשית', 'סירה מנועית', 'אופנוע ים', 'סירת גומי', 'יאכטה מנועית',
]);
const VESSEL_KEYWORDS = ['שייט', 'סירה', 'יאכטה', 'מפרשית', 'ספינה', 'אופנוע ים', 'גומי', 'סירת'];

const VESSEL_MANUFACTURERS = ['sea-doo', 'yamaha marine', 'beneteau', 'jeanneau', 'zodiac', 'highfield', 'brig'];

function checkVessel(vehicleType, nickname) {
  if (!vehicleType && !nickname) return false;
  const combined = `${vehicleType || ''} ${nickname || ''}`;
  if (VESSEL_EXACT.has(vehicleType)) return true;
  return VESSEL_KEYWORDS.some(kw => combined.includes(kw));
}

// Extended check including manufacturer
function checkVesselFull(vehicleType, nickname, manufacturer) {
  if (checkVessel(vehicleType, nickname)) return true;
  if (manufacturer && VESSEL_MANUFACTURERS.some(m => manufacturer.toLowerCase().includes(m))) return true;
  return false;
}

/**
 * Get theme tokens based on vehicle type.
 *
 * Note: references `OFFROAD_EXACT` and `offroad` which are declared
 * below in this file. JavaScript hoists const declarations to the
 * module top of the binding scope, so by the time the function is
 * CALLED (post-module-init) both are initialized. The eslint
 * `no-use-before-define` rule fires anyway — disabled here because
 * moving the data tables above the export would force the whole
 * file to read bottom-up. Keeping the order (functions first, data
 * below) is the project convention.
 */
 
export function getTheme(vehicleType, nickname, manufacturer) {
  if (checkVesselFull(vehicleType, nickname, manufacturer)) return marine;
  // Off-road gets the brown/earthy theme
  // (check has to come BEFORE motorcycle/truck keyword matching)
  // eslint-disable-next-line no-use-before-define
  if (vehicleType && OFFROAD_EXACT.has(vehicleType)) return offroad;
  return C;
}

/**
 * Check if a vehicle type is a vessel (for icon selection etc.)
 */
export function isVesselType(vehicleType, nickname) {
  return checkVessel(vehicleType, nickname);
}

/**
 * Get the lucide icon name string based on vehicle type.
 * Usage: import { getVehicleIconName } from '@/lib/designTokens';
 *        const iconName = getVehicleIconName(vehicle.vehicle_type, vehicle.nickname);
 * Then use a map to render the actual icon component.
 */
const MOTO_KEYWORDS = ['קטנוע', 'moto', 'bike', 'scooter'];
// 2026-05-17: 'אנדורו' joins the moto set (street-legal, plate-carrying
// dual-sport). 'מוטוקרוס' stays out of MOTO_EXACT — it's off-road only,
// no plate, no road registration — and lives in OFFROAD_EXACT alone.
// Both share the same maintenance catalog via aliases in
// MaintenanceCatalog.jsx.
const MOTO_EXACT = new Set(['אופנוע כביש', 'אופנוע שטח', 'קטנוע', 'אנדורו']);
const MOTO_MANUFACTURERS = ['sym', 'kymco', 'vespa', 'piaggio', 'yamaha moto', 'honda moto', 'ktm', 'bmw motorrad', 'harley', 'ducati', 'kawasaki', 'suzuki moto', 'aprilia', 'triumph', 'royal enfield'];
const TRUCK_KEYWORDS = ['משאית', 'truck'];
const TRUCK_MANUFACTURERS = ['man', 'scania', 'volvo trucks', 'daf', 'iveco', 'mercedes trucks'];
const OFFROAD_EXACT = new Set(["כלי שטח", "ג'יפ שטח", 'טרקטורון', 'אופנוע שטח', 'אנדורו', 'מוטוקרוס', 'RZR', 'מיול', 'באגי חולות']);
// כלי צמ"ה (Construction Machinery). Mirrors CME_SUBCATEGORIES dbName
// list in VehicleTypeSelector.jsx + the legacy 'רכב צמ"ה' that pre-CME
// rows might still carry. Anything in this set categorises as 'cme'.
//
// This is the ONE list. Vehicles.jsx (tabs) and DateStatusUtils.jsx
// (isCme, engine hours) build on it instead of keeping copies; the copies
// had drifted, which is how the three labels at the end went unrecognised.
// The server keeps its own copy (it can't import from src): CME_VEHICLE_TYPES
// in supabase/functions/gov-sync-vehicles/index.ts, and cmeTypes.test.js
// fails if the two ever differ.
export const CME_EXACT = new Set([
  'מחפר', 'מחפר זחלי', 'מחפר אופני', 'מיני מחפר', 'מחפרון',
  'דחפור', 'דחפור זחלי',
  'שופל', 'מעמיס אופני', 'מעמיס זחלי', 'מיני מעמיס',
  'בובקט',
  'טליהנדלר', 'מלגזה', 'מלגזת שטח',
  'מפלסת',
  'מכבש', 'מכבש אספלט', 'מכבש קרקע',
  'מערבל בטון', 'משאבת בטון',
  'מנוף', 'מנוף נייד', 'מנוף זחלי',
  'מקדח קרקע', 'ציוד קידוח',
  'רכב צמ"ה',  // legacy umbrella label
  // Found on real vehicles 2026-09-24 and recognised nowhere until then:
  // the category name itself saved as the type (7 vehicles), and two roller
  // labels that never came from the type picker (1 each).
  'כלי צמ"ה', 'מכבש גלילי ממונע', 'מכבש גליל ידני',
]);
// Special / catch-all bucket: items that don't fit any precise category.
const SPECIAL_EXACT = new Set([
  'רכב מיוחד', 'רכב אספנות', 'טרקטור', 'נגרר', 'קרוואן',
  'אוטובוס', 'מחרשה', 'רכב תפעולי',
]);
// Generator (גנרטור) — its own category. A single canonical vehicle_type
// ('גנרטור'); the specific subtype (ביתי / חירום / תעשייתי …) lives in the
// dedicated `generator_type` column, not in vehicle_type. Work-hours metered.
const GENERATOR_EXACT = new Set(['גנרטור']);

/** True when this vehicle_type is a generator. */
export function isGeneratorType(vehicleType) {
  return GENERATOR_EXACT.has(vehicleType);
}

export function isOffroadType(vehicleType) {
  return OFFROAD_EXACT.has(vehicleType);
}

//  Off-road / earthy theme (rich chocolate brown)
export const offroad = {
  ..._shared,
  bg:        '#FFFFFF',
  primary:   '#5D4037',     // rich chocolate brown (Material Brown 700)
  accent:    '#795548',     // medium brown
  light:     '#EFEBE9',     // very light beige
  grad:      'linear-gradient(135deg, #4E342E 0%, #6D4C41 100%)',
  yellow:    '#FBBF24',
  yellowSoft:'#EFEBE9',
  card:      '#FFFFFF',
  muted:     '#5F534C',
  border:    '#D7CCC8',
  text:      '#3E2723',
};

/**
 * Get visual identity (icon key + theme) for a vehicle.
 * Returns { iconKey: string, theme: object }
 * iconKey can be: 'ship', 'bike-road', 'truck', 'car',
 *                 'atv', 'jeep-off', 'dirt-bike', 'buggy', 'dune-buggy', 'mountain'
 */
export function getVehicleVisual(vehicle) {
  if (!vehicle) return { iconKey: 'car', theme: C };
  const vt = vehicle.vehicle_type;
  const nick = vehicle.nickname;
  const mfr = vehicle.manufacturer;

  // Generator — Zap (⚡) icon, reuses the default green theme (no dedicated
  // theme: identity is carried by the icon + label, per design decision).
  if (GENERATOR_EXACT.has(vt)) return { iconKey: 'generator', theme: C };

  // Vessel
  if (checkVesselFull(vt, nick, mfr)) return { iconKey: 'ship', theme: marine };

  // Off-road specifics.
  // 2026-05-17: אנדורו ומוטוקרוס שניהם אופנועי שטח לכל דבר ועניין
  // מבחינת אייקון ועיצוב. ההבדל ביניהם נוגע רק לטופס הרכב (רישוי,
  // טסט, ביטוח), לא לתצוגה ויזואלית.
  if (vt === 'אופנוע שטח' || vt === 'אנדורו' || vt === 'מוטוקרוס') {
    return { iconKey: 'dirt-bike', theme: offroad };
  }
  if (vt === 'טרקטורון') return { iconKey: 'atv', theme: offroad };
  if (vt === "ג'יפ שטח") return { iconKey: 'jeep-off', theme: offroad };
  if (vt === 'RZR' || vt === 'מיול') return { iconKey: 'buggy', theme: offroad };
  if (vt === 'באגי חולות') return { iconKey: 'dune-buggy', theme: offroad };
  if (OFFROAD_EXACT.has(vt)) return { iconKey: 'mountain', theme: offroad };

  // Other categories by keyword
  const cat = getVehicleCategory(vt, nick, mfr);
  if (cat === 'motorcycle') return { iconKey: 'bike-road', theme: C };
  if (cat === 'truck') return { iconKey: 'truck', theme: C };
  return { iconKey: 'car', theme: C };
}

export function getVehicleCategory(vehicleType, nickname, manufacturer) {
  const combined = `${vehicleType || ''} ${nickname || ''} ${manufacturer || ''}`.toLowerCase();
  // Vessel FIRST so "אופנוע ים" doesn't get caught by the motorcycle
  // keyword check below.
  if (checkVesselFull(vehicleType, nickname, manufacturer)) return 'vessel';
  // Generator — exact, single canonical type. Checked early so it never
  // falls through to keyword matching (car).
  if (GENERATOR_EXACT.has(vehicleType)) return 'generator';
  // Off-road exact check before any keyword matching, so "טרקטורון"
  // isn't conflated with "טרקטור" and "RZR" doesn't fall through to car.
  if (OFFROAD_EXACT.has(vehicleType)) return 'offroad';
  // CME exact check before truck keywords (otherwise "מלגזה" would
  // hit truck's keyword list, even though it's actually CME now).
  if (CME_EXACT.has(vehicleType)) return 'cme';
  // Special / catch-all category — trailers, vintage, agricultural
  // tractors, buses. Tractors deliberately NOT in CME (they're more
  // agriculture than construction in our taxonomy).
  if (SPECIAL_EXACT.has(vehicleType)) return 'special';
  // Motorcycle — exact list first, then keywords/manufacturers as a
  // softer fallback (e.g. user-typed manufacturer matches Honda, KTM…)
  if (MOTO_EXACT.has(vehicleType)) return 'motorcycle';
  if (MOTO_KEYWORDS.some(kw => combined.includes(kw))) return 'motorcycle';
  if (MOTO_MANUFACTURERS.some(m => combined.includes(m))) return 'motorcycle';
  if (TRUCK_KEYWORDS.some(kw => combined.includes(kw))) return 'truck';
  if (TRUCK_MANUFACTURERS.some(m => combined.includes(m))) return 'truck';
  return 'car';
}
