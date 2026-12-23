import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { rethink, rethinkExtended } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Rowmate", template: "%s | Rowmate" },
  description: "Walk into class knowing nobody, tap one button, and leave with a study group.",
  applicationName: "Rowmate",
  appleWebApp: { capable: true, title: "Rowmate", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#16307a",
  // The keyboard shrinks the page on Android, so the message box stays in view.
  interactiveWidget: "resizes-content",
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${rethink.variable} ${rethinkExtended.variable}`}>
      <body>{children}</body>
    </html>
  );
}
