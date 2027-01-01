import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Instrument_Sans } from "next/font/google";
import "./globals.css";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--display" });
const body = Instrument_Sans({ subsets: ["latin"], variable: "--body" });

const url = "https://holdfast-rooms.vercel.app";
const title = "Holdfast: one enquiry, every room in the group";
const description =
  "Event booking across several venue brands. It reads an enquiry, finds a free room in every brand, and holds it without double bookings. A demo.";

// Each page gets its own address, title and text. The picture is opengraph-image.jpg.
export const metadata: Metadata = {
  metadataBase: new URL(url),
  title: { default: title, template: "%s · Holdfast" },
  description,
  applicationName: "Holdfast",
  alternates: { canonical: "./" },
  openGraph: { type: "website", siteName: "Holdfast", locale: "en_US", url: "./" },
  twitter: { card: "summary_large_image" },
};

/** Tells search engines what this is. */
const about = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "Holdfast",
  url,
  description,
  applicationCategory: "BusinessApplication",
  operatingSystem: "Any",
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  creator: { "@type": "Organization", name: "ESnapup", url: "https://www.esnapup.com" },
};
export const viewport: Viewport = { colorScheme: "light dark" };
export const dynamic = "force-dynamic"; // each page carries its own nonce

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body>
        <script type="application/ld+json">{JSON.stringify(about)}</script>
        <a className="skip" href="#main">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
