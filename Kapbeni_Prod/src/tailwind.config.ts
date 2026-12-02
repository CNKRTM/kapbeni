import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      // UI A Stufe 1 (02.12.2026): Farben aus src/styles/kb.css (Entwurf A „Pazar“).
      // primary = --red, primary-container = --red2; die alten Seiten tragen so schon die neuen Farben.
      colors: {
        primary: '#E53935',
        'primary-container': '#B61722',
        'kb-red': '#E53935',
        'kb-red2': '#B61722',
        'kb-redsoft': '#FDECEC',
        'kb-bg': '#F6F7F9',
        'kb-ink': '#1A1D23',
        'kb-ink2': '#4B5260',
        'kb-mute': '#8A909C',
        'kb-line': '#E7E9EE',
        'kb-green': '#1E9E5A',
        'kb-gold': '#F2A900',
        secondary: '#1d4ed8',
        'secondary-container': '#1e40af',
        tertiary: '#15803d',
        'tertiary-container': '#166534',
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        kb: '0 1px 2px rgba(20,22,30,.05),0 6px 22px rgba(20,22,30,.07)',
        kb2: '0 12px 40px rgba(20,22,30,.16)',
      },
      borderRadius: {
        kb: '16px',
      },
      fontSize: {
        '3.5xl': ['2rem', { lineHeight: '2.25rem' }],
      },
    },
  },
  plugins: [],
}

export default config
