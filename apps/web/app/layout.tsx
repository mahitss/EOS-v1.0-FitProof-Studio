import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

const SITE_NAME = "FitProof Studio";
const SITE_TITLE =
  "FitProof Studio — AI try-on preview with browser pre-flight";
const SITE_DESCRIPTION =
  "FitProof Studio pre-flights photos in your browser (EXIF/GPS stripped before upload, metadata-free originals kept as-is), streams try-on through a SHA-256 cached Go SSE gateway, and exports lookbook PNG cards plus JSON, Markdown and HTML audit reports.";

export const metadata: Metadata = {
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    "FitProof Studio",
    "AI try-on preview",
    "virtual try-on",
    "client-side image pre-flight",
    "EXIF stripping",
    "Go SSE gateway",
    "SHA-256 cache",
    "audit exports",
  ],
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    locale: "en_US",
  },
  twitter: {
    card: "summary",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  robots: {
    index: true,
    follow: true,
  },
};

export const viewport: Viewport = {
  themeColor: "#0c0c0b",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-ink font-sans text-paper antialiased">
        {children}
      </body>
    </html>
  );
}
