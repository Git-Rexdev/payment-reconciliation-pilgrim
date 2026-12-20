import Link from "next/link";
import { Suspense } from "react";
import { signOut } from "@/app/actions";
import { Mark, SearchIcon } from "./icons";
import { LinkList, MobileMenu, NavLinks } from "./nav-links";

/**
 * The top bar: no sidebar, because there are five destinations. It sits on the
 * page ground and on the same column as the canvas, so the mark lines up with
 * the page title below it. On a phone the links and search fold into a sheet.
 */
export function Nav() {
  return (
    <header className="bg-ground">
      <div className="column flex h-14 items-center gap-6">
        <Link href="/" className="flex flex-none items-center gap-2.5 text-[15px] font-medium tracking-[-0.01em]">
          <Mark />
          Payment reconciliation
        </Link>
        <nav aria-label="Main" className="hidden flex-1 items-center gap-1 lg:flex">
          {/* The current-page highlight needs the URL, which only exists at request time. */}
          <Suspense fallback={<LinkList pathname={null} />}>
            <NavLinks />
          </Suspense>
        </nav>
        <div className="ml-auto hidden items-center gap-4 lg:flex">
          <OrderSearch />
          <form action={signOut}>
            <button type="submit" className="text-sm font-medium text-muted transition-colors hover:text-ink">
              Sign out
            </button>
          </form>
        </div>
        <Suspense fallback={null}>
          <MobileMenu search={<OrderSearch wide />} signOut={signOut} />
        </Suspense>
      </div>
    </header>
  );
}

/** Jump straight to an order's trail: the lookup finance does when a customer writes in. */
export function OrderSearch({ wide = false }: { wide?: boolean }) {
  return (
    <form action="/find" method="get" role="search" className={`relative ${wide ? "w-full" : "w-52 lg:w-60"}`}>
      <SearchIcon size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
      <input
        name="q"
        type="search"
        required
        aria-label="Find an order by its id"
        placeholder="Find an order"
        autoComplete="off"
        spellCheck={false}
        className={`input w-full pl-8 ${wide ? "h-11 text-base" : ""}`}
      />
    </form>
  );
}
