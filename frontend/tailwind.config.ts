/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        terminal: {
          bg: 'var(--tp-bg)',
          surface: 'var(--tp-surface)',
          card: 'var(--tp-card)',
          'card-hi': 'var(--tp-card-hi)',
          border: 'var(--tp-border)',
          'border-hi': 'var(--tp-border-hi)',
          fg: 'var(--tp-fg)',
          muted: 'var(--tp-muted)',
        },
        bull: 'rgb(var(--tp-bull-rgb) / <alpha-value>)',
        bear: 'rgb(var(--tp-bear-rgb) / <alpha-value>)',
        warn: '#F59E0B',
        accent: 'rgb(var(--tp-accent-rgb) / <alpha-value>)',
        'accent-2': 'rgb(var(--tp-accent-2-rgb) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['Sora', 'Inter', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
      fontSize: {
        '2xs': ['11px', { lineHeight: '1.35' }],
        xs: ['12px', { lineHeight: '1.4' }],
        sm: ['13px', { lineHeight: '1.45' }],
        base: ['14px', { lineHeight: '1.5' }],
        lg: ['16px', { lineHeight: '1.45' }],
        '2xl': ['22px', { lineHeight: '1.25' }],
        '3xl': ['28px', { lineHeight: '1.15' }],
      },
      borderRadius: {
        md: '8px',
        lg: '12px',
        xl: '16px',
        '2xl': '20px',
      },
      boxShadow: {
        card: 'var(--tp-shadow-card)',
        'card-hover': 'var(--tp-shadow-card-hover)',
        glow: 'var(--tp-shadow-glow)',
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(100%)' },
        },
        'pulse-dot': {
          '0%': { transform: 'scale(0.95)', opacity: '0.75' },
          '70%': { transform: 'scale(2.1)', opacity: '0' },
          '100%': { transform: 'scale(2.1)', opacity: '0' },
        },
        sheen: {
          '0%': { transform: 'translateX(-140%) skewX(-20deg)' },
          '100%': { transform: 'translateX(240%) skewX(-20deg)' },
        },
        aurora: {
          '0%': { transform: 'translate3d(-3%, -2%, 0) scale(1)' },
          '50%': { transform: 'translate3d(4%, 3%, 0) scale(1.06)' },
          '100%': { transform: 'translate3d(-2%, 4%, 0) scale(0.97)' },
        },
        ticker: {
          '0%': { transform: 'translate3d(0, 0, 0)' },
          '100%': { transform: 'translate3d(-50%, 0, 0)' },
        },
      },
      animation: {
        'fade-up': 'fade-up 220ms cubic-bezier(0.22, 1, 0.36, 1) both',
        shimmer: 'shimmer 1.6s infinite linear',
        'pulse-dot': 'pulse-dot 1.8s cubic-bezier(0, 0, 0.2, 1) infinite',
        sheen: 'sheen 650ms cubic-bezier(0.22, 1, 0.36, 1)',
        aurora: 'aurora 42s ease-in-out infinite alternate',
        ticker: 'ticker 40s linear infinite',
      },
    },
  },
  plugins: [],
};
