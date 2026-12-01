import type { Metadata, Viewport } from "next";
import { Bowlby_One, Inter } from "next/font/google";
import "./globals.css";

const display = Bowlby_One({ subsets: ["latin"], weight: "400", variable: "--font-display", display: "swap" });
const sans = Inter({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-sans", display: "swap" });
export const metadata: Metadata = { title: { default: "Headcount Desk, Basil & Brass", template: "%s, Headcount Desk" }, description: "Upload one guest list. Get one headcount and dietary summary you can rely on." };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#000000" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en-IN" className={`${display.variable} ${sans.variable}`}><body><a className="skip" href="#main">Skip to content</a>{children}</body></html>;
}
