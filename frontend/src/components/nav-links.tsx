"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Overview" },
  { href: "/exceptions", label: "Exceptions" },
  { href: "/imports", label: "Imports" },
  { href: "/webhooks", label: "Webhooks" },
  { href: "/alerts", label: "Alerts" },
] as const;

/** The links with the current page highlighted. Reads the URL, so render it inside <Suspense>. */
export function NavLinks() {
  return <LinkList pathname={usePathname()} />;
}

/** The links themselves; with `pathname` null (before the URL is known) nothing is highlighted. */
export function LinkList({ pathname }: { pathname: string | null }) {
  const active = (href: string) => pathname !== null && (href === "/" ? pathname === "/" : pathname.startsWith(href));
  return (
    <>
      {LINKS.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={active(href) ? "page" : undefined}
          className={`rounded-md px-3 py-1.5 text-sm ${active(href) ? "bg-surface-2 font-medium text-ink" : "text-ink-2 hover:text-ink"}`}
        >
          {label}
        </Link>
      ))}
    </>
  );
}
