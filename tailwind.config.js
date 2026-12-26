/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#06080d",
          900: "#090c13",
          850: "#0c1018",
          800: "#10151f",
          750: "#141a25",
          700: "#19212e",
          600: "#222c3d",
          500: "#2d3a4e",
        },
        mist: {
          50: "#f2f6fc",
          100: "#e6edf7",
          200: "#c8d3e3",
          300: "#a3b2c8",
          400: "#7e8da3",
          500: "#66758a",
        },
        azure: {
          300: "#9bb9ff",
          400: "#77a0ff",
          500: "#4d82ff",
          600: "#3268e8",
          700: "#2853bd",
        },
      },
      fontFamily: {
        sans: ["Inter Variable", "Inter", "system-ui", "sans-serif"],
        display: ["Manrope Variable", "Manrope", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono Variable", "JetBrains Mono", "monospace"],
      },
      boxShadow: {
        panel: "0 24px 70px -28px rgba(0, 0, 0, 0.85)",
        lift: "0 12px 32px -16px rgba(0, 0, 0, 0.8)",
        focus: "0 0 0 1px rgba(77,130,255,.65), 0 0 0 4px rgba(77,130,255,.12)",
      },
      keyframes: {
        "fade-up": {
          from: { opacity: "0", transform: "translateY(6px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "fade-in": {
          from: { opacity: "0" },
          to: { opacity: "1" },
        },
        "scale-in": {
          from: { opacity: "0", transform: "scale(.975) translateY(-2px)" },
          to: { opacity: "1", transform: "scale(1) translateY(0)" },
        },
        "drawer-in": {
          from: { transform: "translateX(-100%)" },
          to: { transform: "translateX(0)" },
        },
        shimmer: {
          "0%": { backgroundPosition: "200% 0" },
          "100%": { backgroundPosition: "-200% 0" },
        },
        "pulse-soft": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: ".45" },
        },
      },
      animation: {
        "fade-up": "fade-up .35s cubic-bezier(.2,.7,.2,1) both",
        "fade-in": "fade-in .2s ease both",
        "scale-in": "scale-in .16s cubic-bezier(.2,.7,.2,1) both",
        "drawer-in": "drawer-in .24s cubic-bezier(.2,.7,.2,1) both",
        shimmer: "shimmer 2.2s linear infinite",
        "pulse-soft": "pulse-soft 1.6s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
