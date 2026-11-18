import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
    "./src/features/**/*.{ts,tsx}",
    "./src/hooks/**/*.{ts,tsx}",
    "./src/lib/**/*.{ts,tsx}",
  ],
  theme: {
    container: {
      center: true,
      padding: "1.5rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      colors: {
        info: "hsl(var(--info))",
        canvas: "hsl(var(--canvas))",
        carbon: {
          DEFAULT: "hsl(var(--carbon))",
          foreground: "hsl(var(--carbon-foreground))",
          muted: "hsl(var(--carbon-muted))",
        },
        highlight: {
          DEFAULT: "hsl(var(--highlight))",
          soft: "hsl(var(--highlight-soft))",
        },
        panel: {
          DEFAULT: "hsl(var(--panel))",
          foreground: "hsl(var(--panel-foreground))",
          muted: "hsl(var(--panel-muted))",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
          hover: "hsl(var(--primary-hover))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        success: {
          DEFAULT: "hsl(var(--success))",
          foreground: "hsl(var(--success-foreground))",
          muted: "hsl(var(--success-muted))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
          muted: "hsl(var(--warning-muted))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)", "Segoe UI", "sans-serif"],
        display: ["var(--font-sans)", "Segoe UI", "sans-serif"],
        print: ["var(--font-print)", "var(--font-mono)", "Nirmala UI", "monospace"],
        mono: ["var(--font-mono)", "Consolas", "monospace"],
      },
      // Paper has small corners. Radius follows the object: a sheet, a control, a stamp.
      borderRadius: {
        "3xl": "0.75rem",
        "2xl": "0.5rem",
        xl: "0.4375rem",
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 3px)",
      },
      boxShadow: {
        panel: "0 1px 0 hsl(var(--foreground) / 0.08)",
        lift: "5px 5px 0 hsl(var(--foreground) / 0.14)",
        inset: "inset 0 0 0 1px hsl(var(--foreground) / 0.04)",
        key: "0 2px 0 hsl(var(--foreground))",
        "key-soft": "0 2px 0 hsl(var(--foreground) / 0.32)",
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
