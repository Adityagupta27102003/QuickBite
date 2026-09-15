/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      colors: {
        brand: {
          50: '#fff7ed',
          100: '#ffedd5',
          200: '#fed7aa',
          300: '#fdba74',
          400: '#fb923c',
          500: '#f97316',
          600: '#ea580c',
          700: '#c2410c',
          800: '#9a3412',
          900: '#7c2d12',
        },
        // Warm-tinted neutrals - cooler grays make food look unappetising.
        ink: {
          50: '#faf9f7',
          100: '#f4f2ef',
          200: '#e7e3de',
          300: '#d4cec7',
          400: '#a29a91',
          500: '#78706a',
          600: '#5a5450',
          700: '#433f3c',
          800: '#2b2826',
          900: '#1a1817',
        },
      },
      boxShadow: {
        // Layered, low-opacity shadows read as "lifted" rather than "outlined".
        card: '0 1px 2px rgba(26, 24, 23, 0.04), 0 4px 12px rgba(26, 24, 23, 0.05)',
        'card-hover': '0 2px 4px rgba(26, 24, 23, 0.05), 0 12px 28px rgba(26, 24, 23, 0.12)',
        header: '0 1px 3px rgba(26, 24, 23, 0.06)',
      },
      borderRadius: {
        '2xl': '1rem',
        '3xl': '1.5rem',
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'fade-up': 'fade-up 0.35s ease-out both',
      },
    },
  },
  plugins: [],
};
