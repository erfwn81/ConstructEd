import localFont from "next/font/local";

/** Rethink Sans, served by the app. License in fonts/OFL.txt. */
export const rethink = localFont({
  src: "./fonts/rethink-sans-latin-wght-normal.woff2",
  weight: "400 800",
  variable: "--font-rethink",
  display: "swap",
});

/** Accented letters beyond Western Europe. The browser fetches it only when a name needs it. */
export const rethinkExtended = localFont({
  src: "./fonts/rethink-sans-latin-ext-wght-normal.woff2",
  weight: "400 800",
  variable: "--font-rethink-ext",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});
