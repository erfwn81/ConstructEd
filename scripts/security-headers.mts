/**
 * The headers every page is sent with. Real classes talk to one Supabase
 * project, with requests and a live connection. Everything else, fonts
 * included, is served by the app itself, and this makes the browser enforce it.
 *
 * "next dev" and the finished site both use this list.
 */
export function securityHeaders({ supabaseUrl, isDev = false }: { supabaseUrl?: string; isDev?: boolean }) {
  const supabase = supabaseUrl ? new URL(supabaseUrl).origin : null;
  const outside = supabase ? ` ${supabase} ${supabase.replace("http", "ws")}` : "";

  const contentSecurityPolicy = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${outside}${isDev ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "same-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ];
}
