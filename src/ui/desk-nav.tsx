"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const PLACES = [
  ["/desk", "Enquiries"],
  ["/desk/calendar", "Calendar"],
  ["/desk/sync", "Connected systems"],
  ["/desk/reports", "Reports"],
  ["/desk/quality", "Reading quality"],
  ["/desk/agents", "AI agents"],
] as const;

export function DeskNav() {
  const path = usePathname();
  const here = (href: string) =>
    href === "/desk" ? path === href || path.startsWith("/desk/enquiries") || path.startsWith("/desk/bookings") : path.startsWith(href);
  return (
    <>
      <Link href="/" className="name">
        Holdfast
      </Link>
      <nav aria-label="Desk">
        {PLACES.map(([href, label]) => (
          <Link key={href} href={href} aria-current={here(href) ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
    </>
  );
}
