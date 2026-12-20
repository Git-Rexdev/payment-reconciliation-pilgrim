import Link from "next/link";
import { Suspense } from "react";
import { signOut } from "@/app/actions";
import { LinkList, NavLinks } from "./nav-links";

export function Nav() {
  return (
    <header className="border-b border-hairline bg-surface">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3">
        <Link href="/" className="font-semibold">
          Payment reconciliation
        </Link>
        <nav aria-label="Main" className="flex flex-1 flex-wrap gap-1">
          {/* The current-page highlight needs the URL, which only exists at request time. */}
          <Suspense fallback={<LinkList pathname={null} />}>
            <NavLinks />
          </Suspense>
        </nav>
        <form action={signOut}>
          <button type="submit" className="text-sm text-ink-2 hover:text-ink">
            Sign out
          </button>
        </form>
      </div>
    </header>
  );
}
