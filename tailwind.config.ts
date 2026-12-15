import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./hooks/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "var(--font-sans)",
          "var(--font-devanagari)",
          "var(--font-kannada)",
          "var(--font-tamil)",
          "system-ui",
          "sans-serif",
        ],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
        devanagari: [
          "var(--font-devanagari)",
          "var(--font-sans)",
          "sans-serif",
        ],
        kannada: ["var(--font-kannada)", "var(--font-sans)", "sans-serif"],
        tamil: ["var(--font-tamil)", "var(--font-sans)", "sans-serif"],
      },
      colors: {
        parchi: {
          canvas: "#F8FAFC",
          card: "#FFFFFF",
          border: "#E2E8F0",
          ink: "#0F172A",
          muted: "#475569",
          emerald: "#047857",
          emeraldHover: "#065F46",
          emeraldTint: "#ECFDF5",
          amber: "#B45309",
          amberTint: "#FFFBEB",
          blue: "#1D4ED8",
          blueTint: "#EFF6FF",
        },
        brand: {
          50: "#ecfdf5",
          100: "#d1fae5",
          500: "#10b981",
          600: "#059669",
          700: "#047857",
          900: "#064e3b",
        },
      },
    },
  },
  plugins: [],
};

export default config;
