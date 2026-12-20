"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { CrossIcon, MenuIcon } from "./icons";

const LINKS = [
  { href: "/", label: "Overview" },
  { href: "/exceptions", label: "Exceptions" },
  { href: "/imports", label: "Imports" },
  { href: "/webhooks", label: "Webhooks" },
  { href: "/alerts", label: "Alerts" },
] as const;

const isActive = (pathname: string | null, href: string) =>
  pathname !== null && (href === "/" ? pathname === "/" : pathname.startsWith(href) || (href === "/exceptions" && pathname.startsWith("/orders")));

/** The links with the current page highlighted. Reads the URL, so render it inside <Suspense>. */
export function NavLinks() {
  return <LinkList pathname={usePathname()} />;
}

/** The links themselves; with `pathname` null (before the URL is known) nothing is highlighted. */
export function LinkList({ pathname }: { pathname: string | null }) {
  return (
    <>
      {LINKS.map(({ href, label }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${active ? "bg-active text-ink" : "text-muted hover:text-ink"}`}
          >
            {label}
          </Link>
        );
      })}
    </>
  );
}

/** On a phone: a menu button that opens the links, the order search and sign-out as a full-screen sheet. */
export function MobileMenu({ search, signOut }: { search: ReactNode; signOut: () => Promise<void> }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [openedAt, setOpenedAt] = useState(pathname);

  // Close the sheet when the page changes (state reset during render, not in an effect).
  if (open && openedAt !== pathname) {
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <div className="ml-auto lg:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="mobile-menu"
        onClick={() => {
          setOpenedAt(pathname);
          setOpen(true);
        }}
        className="btn btn-secondary h-10 px-3"
      >
        <MenuIcon />
        Menu
      </button>
      {open ? (
        <div id="mobile-menu" role="dialog" aria-modal="true" aria-label="Menu" className="fixed inset-0 z-50 flex flex-col bg-ground">
          <div className="column flex h-14 flex-none items-center justify-between">
            <span className="text-[15px] font-medium">Payment reconciliation</span>
            <button type="button" onClick={() => setOpen(false)} className="btn btn-secondary h-10 px-3" autoFocus>
              <CrossIcon />
              Close
            </button>
          </div>
          <div className="column flex flex-col gap-6 overflow-y-auto pt-2 pb-8">
            {search}
            <nav aria-label="Main" className="flex flex-col">
              {LINKS.map(({ href, label }) => {
                const active = isActive(pathname, href);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={`flex h-12 items-center rounded-md px-3 text-base font-medium ${active ? "bg-active text-ink" : "text-muted"}`}
                  >
                    {label}
                  </Link>
                );
              })}
            </nav>
            <form action={signOut}>
              <button type="submit" className="btn btn-secondary h-11 w-full">
                Sign out
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
