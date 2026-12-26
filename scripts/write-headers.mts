// Runs after "next build". Cloudflare reads the headers from out/_headers,
// because a static site has no server of its own to send them.
import { writeFileSync } from "node:fs";
import nextEnv from "@next/env";
import { securityHeaders } from "./security-headers.mts";

// The same .env files, in the same order, that "next build" just used.
nextEnv.loadEnvConfig(process.cwd(), false, { info: () => {}, error: console.error });

const everyPage = securityHeaders({ supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL });

writeFileSync(
  "out/_headers",
  [
    "/*",
    ...everyPage.map(({ key, value }) => `  ${key}: ${value}`),
    // These file names change whenever their content does.
    "/_next/static/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
  ].join("\n"),
);
