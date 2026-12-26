import type { MetadataRoute } from "next";

/** Written once, while building. */
export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Rowmate",
    short_name: "Rowmate",
    description: "Walk into class knowing nobody, tap one button, and leave with a study group.",
    id: "/",
    start_url: "/",
    display: "standalone",
    background_color: "#16307a",
    theme_color: "#16307a",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
