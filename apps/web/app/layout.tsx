import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import {
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_TITLE,
  siteUrl,
} from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  manifest: "/manifest.webmanifest",
  alternates: {
    canonical: "/",
  },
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
    url: "/",
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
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
        <a
          href="#studio-main"
          data-skip-to-studio="true"
          className="fixed left-4 top-4 z-[100] -translate-y-24 rounded-sm bg-acid px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-[0.18em] text-ink opacity-0 focus:translate-y-0 focus:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper"
        >
          Skip to Studio
        </a>
        {children}
      </body>
    </html>
  );
}
