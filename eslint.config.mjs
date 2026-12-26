import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // The rules in core/ also run in Supabase Edge Functions and plain Node,
    // so they may not reach for React, Next.js or the browser.
    files: ["src/core/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: ["react", "react-dom", "next/*", "@/*"] }],
      "no-restricted-globals": ["error", "window", "document", "localStorage", "sessionStorage"],
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    ".wrangler/**",
    "next-env.d.ts",
    "playwright-report/**",
    "test-results/**",
  ]),
]);
