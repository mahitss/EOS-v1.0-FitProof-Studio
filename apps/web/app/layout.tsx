import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "FitProof Studio — AI try-on preview",
  description:
    "FitProof Studio — upload a photo and a garment, optimize both in your browser, and watch the try-on pipeline stream live with honest telemetry and demo mode.",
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
