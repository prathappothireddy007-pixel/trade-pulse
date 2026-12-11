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
          border: 'var(--tp-border)',
          fg: 'var(--tp-fg)',
          muted: 'var(--tp-muted)',
        },
        bull: '#10B981',
        bear: '#EF4444',
        warn: '#F59E0B',
        accent: '#3B82F6',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
    },
  },
  plugins: [],
};
