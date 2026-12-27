import { clsx } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// Pair 2 added custom Tailwind keys (`text-ui-*`, `rounded-ui-*`, `shadow-ui-*`).
// Default tailwind-merge treats unknown `text-*` as colors, so
// `cn('text-primary-foreground', 'text-ui-label')` dropped the foreground
// color. Register every ui-* utility from tailwind.config.js, plus the
// directional radius variants the sheet/drawer/OTP primitives use.
const uiFontSizes = ['ui-screen', 'ui-card-title', 'ui-body', 'ui-label', 'ui-min']
const uiRadii = ['ui-control', 'ui-card', 'ui-surface', 'ui-pill', 'ui-md']
const uiShadows = ['ui-card', 'ui-float']
const roundedGroups = [
  'rounded',
  'rounded-s',
  'rounded-e',
  'rounded-t',
  'rounded-r',
  'rounded-b',
  'rounded-l',
  'rounded-ss',
  'rounded-se',
  'rounded-ee',
  'rounded-es',
  'rounded-tl',
  'rounded-tr',
  'rounded-br',
  'rounded-bl',
]

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: uiFontSizes }],
      shadow: [{ shadow: uiShadows }],
      ...Object.fromEntries(
        roundedGroups.map((group) => [group, [{ [group]: uiRadii }]]),
      ),
    },
  },
})

export function cn(...inputs) {
  return twMerge(clsx(inputs))
}


export const isIframe = window.self !== window.top;
