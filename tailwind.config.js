/** @type {import('tailwindcss').Config} */
module.exports = {
    darkMode: ["class"],
    content: ["./index.html", "./src/**/*.{ts,tsx,js,jsx}"],
  theme: {
  	extend: {
  		borderRadius: {
  			lg: 'var(--radius)',
  			md: 'calc(var(--radius) - 2px)',
  			sm: 'calc(var(--radius) - 4px)',
  			// CR design-system radii. Prefer these in new code.
  			'cr-sm':   'var(--cr-radius-sm)',
  			'cr-md':   'var(--cr-radius-md)',
  			'cr-lg':   'var(--cr-radius-lg)',
  			'cr-xl':   'var(--cr-radius-xl)',
  			'cr-2xl':  'var(--cr-radius-2xl)',
  			'cr-full': 'var(--cr-radius-full)',
  			// Pair 2 scale. Lives here (not tokens.css) so this PR stays
  			// conflict-free with Pair 1, which owns the token files.
  			'ui-control': '12px',
  			'ui-card':    '16px',
  			'ui-surface': '24px',
  			'ui-pill':    '9999px',
  		},
  		boxShadow: {
  			'cr-xs':       'var(--cr-shadow-xs)',
  			'cr-sm':       'var(--cr-shadow-sm)',
  			'cr-md':       'var(--cr-shadow-md)',
  			'cr-lg':       'var(--cr-shadow-lg)',
  			'cr-card':     'var(--cr-shadow-card)',
  			'cr-floating': 'var(--cr-shadow-floating)',
  			'ui-card':  '0 1px 3px rgba(17, 24, 39, 0.06), 0 1px 2px rgba(17, 24, 39, 0.04)',
  			'ui-float': '0 12px 32px rgba(17, 24, 39, 0.14)',
  		},
  		fontSize: {
  			'cr-xs':   ['var(--cr-font-size-xs)',   { lineHeight: 'var(--cr-line-height-normal)' }],
  			'cr-sm':   ['var(--cr-font-size-sm)',   { lineHeight: 'var(--cr-line-height-normal)' }],
  			'cr-base': ['var(--cr-font-size-base)', { lineHeight: 'var(--cr-line-height-normal)' }],
  			'cr-lg':   ['var(--cr-font-size-lg)',   { lineHeight: 'var(--cr-line-height-tight)'  }],
  			'cr-xl':   ['var(--cr-font-size-xl)',   { lineHeight: 'var(--cr-line-height-tight)'  }],
  			'cr-2xl':  ['var(--cr-font-size-2xl)',  { lineHeight: 'var(--cr-line-height-tight)'  }],
  			// Pair 2 type scale. Minimum readable size is 12px.
  			'ui-screen':     ['28px', { lineHeight: '1.2', fontWeight: '800' }],
  			'ui-card-title': ['18px', { lineHeight: '1.2', fontWeight: '700' }],
  			'ui-body':       ['16px', { lineHeight: '1.5', fontWeight: '400' }],
  			'ui-label':      ['13px', { lineHeight: '1.4', fontWeight: '500' }],
  			'ui-min':        ['12px', { lineHeight: '1.4', fontWeight: '500' }],
  		},
  		fontWeight: {
  			'cr-regular':  '400',
  			'cr-medium':   '500',
  			'cr-semibold': '600',
  			'cr-bold':     '700',

			// Retune of Tailwind's OWN weight utilities, 2026-09-10.
			// designer: docs/design-app-typography-alignment.md
			//
			// The app shipped 1780 font-bold call sites, 79% of every weight
			// declaration in src/. When everything is bold nothing is, so the
			// product had no typographic hierarchy at all. Redefining what the
			// utility MEANS changes all 1780 at once with zero call-site edits,
			// and this is the framework mechanism for exactly that, so it is not
			// a stylesheet fighting the utilities.
			//
			// Safe against the accessibility layer: AccessibilityContext scales
			// font-size (15 rules) and never font-weight (0 rules), verified.
			// Reversible by deleting these two lines.
			bold:      '600',
			extrabold: '700',
  		},
  		colors: {
  			// CarReminder design tokens (sprint 1).
  			// Use these in NEW code: bg-cr-surface-card, text-cr-text-primary,
  			// border-cr-border-default, ring-cr-border-focus-ring etc.
  			// The legacy hsl(var(--background)) bindings below stay so shadcn
  			// primitives (Button, Dialog, Select) keep working unchanged.
  			cr: {
  				brand: {
  					primary:       'var(--cr-brand-primary)',
  					'primary-hover': 'var(--cr-brand-primary-hover)',
  					'primary-soft': 'var(--cr-brand-primary-soft)',
  					accent:        'var(--cr-brand-accent)',
  					'accent-hover': 'var(--cr-brand-accent-hover)',
  				},
  				text: {
  					primary:       'var(--cr-text-primary)',
  					secondary:     'var(--cr-text-secondary)',
  					muted:         'var(--cr-text-muted)',
  					disabled:      'var(--cr-text-disabled)',
  					'on-brand':    'var(--cr-text-on-brand)',
  					link:          'var(--cr-text-link)',
  				},
  				surface: {
  					canvas:        'var(--cr-surface-canvas)',
  					subtle:        'var(--cr-surface-subtle)',
  					card:          'var(--cr-surface-card)',
  					elevated:      'var(--cr-surface-elevated)',
  					'brand-soft':  'var(--cr-surface-brand-soft)',
  					input:         'var(--cr-surface-input)',
  				},
  				border: {
  					subtle:        'var(--cr-border-subtle)',
  					DEFAULT:       'var(--cr-border-default)',
  					strong:        'var(--cr-border-strong)',
  					brand:         'var(--cr-border-brand)',
  					'focus-ring':  'var(--cr-border-focus-ring)',
  				},
  				status: {
  					'ok-bg':       'var(--cr-status-ok-bg)',
  					'ok-fg':       'var(--cr-status-ok-fg)',
  					'ok-border':   'var(--cr-status-ok-border)',
  					'ok-solid':    'var(--cr-status-ok-solid)',
  					'warn-bg':     'var(--cr-status-warn-bg)',
  					'warn-fg':     'var(--cr-status-warn-fg)',
  					'warn-border': 'var(--cr-status-warn-border)',
  					'warn-solid':  'var(--cr-status-warn-solid)',
  					'danger-bg':   'var(--cr-status-danger-bg)',
  					'danger-fg':   'var(--cr-status-danger-fg)',
  					'danger-border': 'var(--cr-status-danger-border)',
  					'danger-solid': 'var(--cr-status-danger-solid)',
  					'info-bg':     'var(--cr-status-info-bg)',
  					'info-fg':     'var(--cr-status-info-fg)',
  					'info-border': 'var(--cr-status-info-border)',
  					'info-solid':  'var(--cr-status-info-solid)',
  				},
  			},
  			background: 'hsl(var(--background))',
  			foreground: 'hsl(var(--foreground))',
  			card: {
  				DEFAULT: 'hsl(var(--card))',
  				foreground: 'hsl(var(--card-foreground))'
  			},
  			popover: {
  				DEFAULT: 'hsl(var(--popover))',
  				foreground: 'hsl(var(--popover-foreground))'
  			},
  			primary: {
  				DEFAULT: 'hsl(var(--primary))',
  				foreground: 'hsl(var(--primary-foreground))'
  			},
  			secondary: {
  				DEFAULT: 'hsl(var(--secondary))',
  				foreground: 'hsl(var(--secondary-foreground))'
  			},
  			muted: {
  				DEFAULT: 'hsl(var(--muted))',
  				foreground: 'hsl(var(--muted-foreground))'
  			},
  			accent: {
  				DEFAULT: 'hsl(var(--accent))',
  				foreground: 'hsl(var(--accent-foreground))'
  			},
  			destructive: {
  				DEFAULT: 'hsl(var(--destructive))',
  				foreground: 'hsl(var(--destructive-foreground))'
  			},
  			border: 'hsl(var(--border))',
  			input: 'hsl(var(--input))',
  			ring: 'hsl(var(--ring))',
  			chart: {
  				'1': 'hsl(var(--chart-1))',
  				'2': 'hsl(var(--chart-2))',
  				'3': 'hsl(var(--chart-3))',
  				'4': 'hsl(var(--chart-4))',
  				'5': 'hsl(var(--chart-5))'
  			},
  			sidebar: {
  				DEFAULT: 'hsl(var(--sidebar-background))',
  				foreground: 'hsl(var(--sidebar-foreground))',
  				primary: 'hsl(var(--sidebar-primary))',
  				'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
  				accent: 'hsl(var(--sidebar-accent))',
  				'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
  				border: 'hsl(var(--sidebar-border))',
  				ring: 'hsl(var(--sidebar-ring))'
  			}
  		},
  		keyframes: {
  			'accordion-down': {
  				from: {
  					height: '0'
  				},
  				to: {
  					height: 'var(--radix-accordion-content-height)'
  				}
  			},
  			'accordion-up': {
  				from: {
  					height: 'var(--radix-accordion-content-height)'
  				},
  				to: {
  					height: '0'
  				}
  			}
  		},
  		animation: {
  			'accordion-down': 'accordion-down 0.2s ease-out',
  			'accordion-up': 'accordion-up 0.2s ease-out'
  		}
  	}
  },
  plugins: [require("tailwindcss-animate")],
}