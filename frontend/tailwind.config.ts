/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        terminal: {
          bg: '#0B1120',
          surface: '#111827',
          card: '#161F33',
          border: '#23304A',
          muted: '#8B9BB4',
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
