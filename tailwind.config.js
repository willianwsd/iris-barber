/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Oswald"', 'sans-serif'],
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'sans-serif']
      },
      colors: {
        obsidian: '#09090B',
        ice: '#F4F4F7',
        crimson: '#E11D48',
        cobalt: '#2563EB',
        emerald: '#10B981'
      },
      boxShadow: {
        glass: '0 12px 36px -8px rgba(0, 0, 0, 0.45), inset 0 1px 0 0 rgba(255, 255, 255, 0.1)',
        'glass-light': '0 10px 30px -8px rgba(15, 23, 42, 0.08), inset 0 1px 0 0 rgba(255, 255, 255, 0.85)'
      }
    }
  },
  plugins: []
};
