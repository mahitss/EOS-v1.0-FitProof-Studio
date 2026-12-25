import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FitProof Studio",
    short_name: "FitProof",
    description:
      "Browser pre-flight for person and garment photos, streamed try-on preview with honest telemetry, and lookbook plus audit exports.",
    start_url: "/",
    display: "standalone",
    // Matches --color-ink in app/globals.css and the viewport themeColor.
    background_color: "#0c0c0b",
    theme_color: "#0c0c0b",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
