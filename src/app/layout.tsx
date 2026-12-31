import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Instrument_Sans } from "next/font/google";
import "./globals.css";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--display" });
const body = Instrument_Sans({ subsets: ["latin"], variable: "--body" });

export const metadata: Metadata = {
  title: { default: "Holdfast: one enquiry, every room in the group", template: "%s · Holdfast" },
  description: "Demo: event enquiries, holds and bookings across the brands of a venue group.",
};
export const viewport: Viewport = { colorScheme: "light dark" };
export const dynamic = "force-dynamic"; // each page carries its own nonce

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
