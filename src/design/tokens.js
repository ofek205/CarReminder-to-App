/**
 * Design tokens — JavaScript export
 * ==================================
 *
 * Mirrors src/design/tokens.css for code that can't reach CSS variables
 * (recharts colors, canvas drawings, Capacitor StatusBar config, etc.).
 *
 * Single source of truth principle:
 *   - For DOM styling, prefer CSS variables (`var(--cr-text-primary)`)
 *     or Tailwind classes (`text-cr-text-primary`).
 *   - For JS-driven values (chart palette, programmatic styles), import
 *     from this file: `import { tokens } from '@/design/tokens'`.
 *
 * Keep the values in sync with tokens.css. A test in sprint 6 will lint
 * for drift.
 */

// Brand palette — raw values (avoid using directly in components)
const palette = {
  green: {
    50:  '#F4F7F3',
    100: '#E3F2E6',
    200: '#C5E0CB',
    300: '#8FBE9A',
    400: '#4E9A62',
    500: '#2E9E48',
    600: '#1F7A3A',
    700: '#1F7A3A',
    800: '#0F3D22',
    900: '#14261A',
  },
  amber: {
    50:  '#FFFBEB',
    100: '#FFF3D1',
    200: '#F6E2A0',
    300: '#F5D56A',
    400: '#F2C230',
    500: '#F2C230',
    600: '#C49A18',
    700: '#7A5200',
    800: '#7A5200',
    900: '#5C3E00',
  },
  gray: {
    0:   '#FFFFFF',
    50:  '#FAFAFA',
    100: '#F3F4F6',
    200: '#E5E7EB',
    300: '#D1D5DB',
    400: '#9CA3AF',
    500: '#6B7280',
    600: '#4B5563',
    700: '#374151',
    800: '#1F2937',
    900: '#111827',
  },
  red: {
    50:  '#FDE7E5',
    100: '#F8D0CD',
    200: '#F0B0AB',
    500: '#D6453D',
    600: '#B3261E',
    700: '#B3261E',
    800: '#8C1D18',
  },
  blue: {
    50:  '#EFF6FF',
    100: '#DBEAFE',
    500: '#3B82F6',
    600: '#2563EB',
    700: '#1D4ED8',
    800: '#1E40AF',
  },
  marine: {
    50:  '#E0F7FA',
    100: '#B2EBF2',
    500: '#0C7B93',
    600: '#065A6E',
    700: '#0A3D4D',
  },
  earth: {
    50:  '#EFEBE9',
    100: '#D7CCC8',
    500: '#795548',
    600: '#5D4037',
    700: '#4E342E',
    900: '#3E2723',
  },
};

// Semantic tokens — what components consume
export const tokens = {
  brand: {
    primary:      '#1F7A3A',
    primaryHover: '#0F3D22',
    primarySoft:  '#E3F2E6',
    vivid:        '#2E9E48',
    deep:         '#0F3D22',
    accent:       '#F2C230',
    accentHover:  '#C49A18',
  },
  text: {
    primary:    '#14261A',
    secondary:  '#5F6F63',
    muted:      '#5F6F63',
    disabled:   palette.gray[400],
    onBrand:    '#FFFFFF',
    link:       '#1F7A3A',
  },
  surface: {
    canvas:     '#F4F7F3',
    subtle:     '#EEF1EE',
    card:       '#FFFFFF',
    elevated:   '#FFFFFF',
    overlay:    'rgba(20, 38, 26, 0.55)',
    brandSoft:  '#E3F2E6',
    input:      '#FFFFFF',
  },
  border: {
    subtle:    '#EEF1EE',
    default:   '#D5DDD6',
    strong:    '#B7C4BA',
    brand:     '#1F7A3A',
    focusRing: '#2E9E48',
  },
  status: {
    ok:      { bg: '#E3F2E6', fg: '#176B32', border: '#B7D8C0', solid: '#176B32' },
    warn:    { bg: '#FFF3D1', fg: '#7A5200', border: '#F0D48A', solid: '#7A5200' },
    danger:  { bg: '#FDE7E5', fg: '#B3261E', border: '#F0B0AB', solid: '#B3261E' },
    neutral: { bg: '#EEF1EE', fg: '#4B5D50', border: '#D5DDD6', solid: '#4B5D50' },
    info:    { bg: palette.blue[50], fg: palette.blue[700], border: palette.blue[100], solid: palette.blue[600] },
  },
  space: {
    0: 0, 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48, 16: 64,
  },
  radius: {
    none: 0, sm: 6, md: 10, lg: 14, xl: 20, '2xl': 28, full: 9999,
  },
  shadow: {
    none:     'none',
    xs:       '0 1px 2px rgba(17, 24, 39, 0.04)',
    sm:       '0 1px 3px rgba(17, 24, 39, 0.06), 0 1px 2px rgba(17, 24, 39, 0.04)',
    md:       '0 4px 12px rgba(17, 24, 39, 0.08), 0 2px 4px rgba(17, 24, 39, 0.04)',
    lg:       '0 12px 24px rgba(17, 24, 39, 0.10), 0 4px 8px rgba(17, 24, 39, 0.06)',
    card:     '0 1px 3px rgba(17, 24, 39, 0.06), 0 1px 2px rgba(17, 24, 39, 0.04)',
    floating: '0 12px 32px rgba(17, 24, 39, 0.14)',
  },
  font: {
    size: { xs: 12, sm: 14, base: 16, lg: 18, xl: 22, '2xl': 28 },
    weight: { regular: 400, medium: 500, semibold: 600, bold: 700 },
    lineHeight: { tight: 1.2, normal: 1.5, relaxed: 1.7 },
  },
  z: {
    base: 0, raised: 10, sticky: 20, bottomNav: 40, modal: 50, toast: 60, popover: 70, tooltip: 80,
  },
  // Theme overrides (vessel/offroad). Use for vehicle-themed surfaces.
  themes: {
    marine: {
      brand: { primary: palette.marine[500], primaryHover: palette.marine[600], primarySoft: palette.marine[50] },
      surface: { brandSoft: palette.marine[50] },
      border: { brand: palette.marine[500] },
    },
    earth: {
      brand: { primary: palette.earth[600], primaryHover: palette.earth[700], primarySoft: palette.earth[50] },
      surface: { brandSoft: palette.earth[50] },
      border: { brand: palette.earth[600] },
    },
  },
};

// Convenience: chart-friendly palette in legible order
export const chartPalette = [
  palette.green[600],
  palette.amber[500],
  palette.blue[500],
  palette.red[500],
  palette.marine[500],
  palette.earth[500],
  palette.gray[500],
];

// Raw palette is exported for the rare case a token doesn't exist yet.
// Prefer adding a new semantic token over reaching for raw palette.
export const _palette = palette;

export default tokens;
