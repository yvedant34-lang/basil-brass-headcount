import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Manrope } from "next/font/google";
import "./globals.css";

const serif = Cormorant_Garamond({ subsets: ["latin"], weight: "300", variable: "--font-serif", display: "swap" });
const sans = Manrope({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-sans", display: "swap" });
export const metadata: Metadata = { title: { default: "Headcount Desk, Basil & Brass", template: "%s, Headcount Desk" }, description: "Upload one guest list. Get one headcount and dietary summary you can rely on." };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#292622" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en-IN" className={`${serif.variable} ${sans.variable}`}><body><a className="skip" href="#main">Skip to content</a>{children}</body></html>;
}
