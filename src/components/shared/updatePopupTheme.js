/**
 * Light Direction A palette for the update / what's-new popups only.
 * Hex values live here so these surfaces match the logo tokens even
 * while shared token files are owned by other open PRs.
 *
 * Contrast notes (WCAG AA):
 *   #1F7A3A on #FFFFFF = 5.38:1
 *   #FFFFFF on #1F7A3A = 5.38:1
 *   #5F6F63 on #FFFFFF = 5.33:1
 *   #14261A on #F2C230 = 9.48:1
 *   #0F3D22 on #E3F2E6 is well above 4.5:1
 * Never put white text on #F2C230. Never use #2E9E48 for text.
 */

export const UPDATE_POPUP_THEME = {
  primary: '#1F7A3A',
  primaryText: '#FFFFFF',
  softGreen: '#E3F2E6',
  darkGreen: '#0F3D22',
  ink: '#14261A',
  yellow: '#F2C230',
  canvas: '#F4F7F3',
  card: '#FFFFFF',
  secondary: '#5F6F63',
  overlay: 'rgba(20, 38, 26, 0.45)',
  hairline: '#D5E4D8',
};

export const UPDATE_POPUP_FONT =
  'Rubik, Heebo, system-ui, sans-serif';
