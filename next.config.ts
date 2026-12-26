import type { NextConfig } from "next";
import { securityHeaders } from "./scripts/security-headers.mts";

const isDev = process.env.NODE_ENV === "development";

const nextConfig: NextConfig = {
  // Every page is a finished file in out/, so any static host can serve it.
  output: "export",
  // Keep "next dev" from writing an AGENTS.md into the repo.
  agentRules: false,
  experimental: { agentUpgrade: false },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // The finished site gets its headers from scripts/write-headers.mts instead.
  ...(isDev && {
    headers: async () => [
      { source: "/(.*)", headers: securityHeaders({ supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, isDev }) },
    ],
  }),
};

export default nextConfig;
