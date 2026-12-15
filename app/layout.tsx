import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

const notoSansDevanagari = localFont({
  src: "../public/fonts/NotoSansDevanagari-Regular.ttf",
  variable: "--font-devanagari",
  display: "swap",
  weight: "400",
});

const notoSansKannada = localFont({
  src: "../public/fonts/NotoSansKannada-Regular.ttf",
  variable: "--font-kannada",
  display: "swap",
  weight: "400",
});

const notoSansTamil = localFont({
  src: "../public/fonts/NotoSansTamil-Regular.ttf",
  variable: "--font-tamil",
  display: "swap",
  weight: "400",
});

export const metadata: Metadata = {
  title: "BoliBill — Bolkar Bill Banao",
  description:
    "Daylight-readable voice-first Hinglish & regional estimate, invoice, khata, and UPI settlement ledger for Indian micro-contractors.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#047857",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${notoSansDevanagari.variable} ${notoSansKannada.variable} ${notoSansTamil.variable}`}
    >
      <body className="min-h-[100dvh] bg-[#F8FAFC] md:bg-[#0B1120] text-[#0F172A] antialiased selection:bg-[#ECFDF5] selection:text-[#047857]">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2.5 focus:left-2.5 focus:z-[100] focus:rounded-xl focus:bg-emerald-700 focus:px-4 focus:py-2.5 focus:text-xs focus:font-extrabold focus:text-white focus:shadow-lg"
        >
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
