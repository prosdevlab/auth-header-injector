import type { Config } from 'tailwindcss';

/**
 * A colour role from src/shared/styles/tokens.css, with Tailwind's opacity modifier (`bg-primary/10`)
 * mixed in, so the token file stays plain hex.
 */
const role = (name: string) =>
  `color-mix(in srgb, var(--md-${name}) calc(<alpha-value> * 100%), transparent)`;

/** Each Material 3 role, by its own name: `bg-surface-container`, `text-on-surface-variant`. */
const roles = Object.fromEntries(
  [
    'surface',
    'surface-container-lowest',
    'surface-container-low',
    'surface-container',
    'surface-container-high',
    'surface-container-highest',
    'on-surface',
    'on-surface-variant',
    'outline',
    'outline-variant',
    'on-primary',
    'primary-container',
    'on-primary-container',
    'secondary-container',
    'on-secondary-container',
    'inverse-surface',
    'inverse-on-surface',
    'inverse-primary',
    'on-error',
    'error-container',
    'on-error-container',
    'on-success',
    'success-container',
    'on-success-container',
    'warning-container',
    'scrim',
  ].map((name) => [name, role(name)]),
);

export default {
  content: [
    './src/panel/**/*.{ts,tsx}',
    './src/shared/**/*.{ts,tsx}',
    './src/components/**/*.{ts,tsx}',
  ],
  theme: {
    // Corners of 4, 8, 12 or full: no other radius.
    borderRadius: {
      none: '0',
      sm: '4px',
      DEFAULT: '4px',
      md: '8px',
      lg: '12px',
      xl: '12px',
      full: '9999px',
    },
    extend: {
      fontFamily: {
        sans: ['system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
        mono: ['ui-monospace', '"SF Mono"', 'Menlo', 'monospace'],
      },
      colors: {
        ...roles,
        // shadcn's names, mapped onto the roles rather than kept beside them.
        border: role('outline-variant'),
        input: role('outline'),
        ring: role('primary'),
        background: role('surface'),
        foreground: role('on-surface'),
        primary: { DEFAULT: role('primary'), foreground: role('on-primary') },
        secondary: {
          DEFAULT: role('secondary-container'),
          foreground: role('on-secondary-container'),
        },
        destructive: { DEFAULT: role('error'), foreground: role('on-error') },
        muted: { DEFAULT: role('surface-container-high'), foreground: role('on-surface-variant') },
        accent: {
          DEFAULT: role('secondary-container'),
          foreground: role('on-secondary-container'),
        },
        popover: { DEFAULT: role('surface-container'), foreground: role('on-surface') },
        card: { DEFAULT: role('surface-container-low'), foreground: role('on-surface') },
        error: role('error'),
        success: role('success'),
        warning: role('warning'),
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
} satisfies Config;
