import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Holdfast",
    short_name: "Holdfast",
    description:
      "Event booking across several venue brands. It reads an enquiry, finds a free room in every brand, and holds it without double bookings. A demo.",
    start_url: "./",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#17203a",
    icons: [
      { src: "icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
