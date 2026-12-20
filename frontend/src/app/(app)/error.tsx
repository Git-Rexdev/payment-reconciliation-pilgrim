"use client";

import { AlertIcon } from "@/components/icons";

/** A page whose data couldn't load: say what failed, in place, with a way to try again. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section role="alert" className="rounded-lg border border-border bg-surface px-5 py-5">
      <h1 className="flex items-center gap-2 text-base font-medium">
        <AlertIcon className="text-negative" />
        Couldn&rsquo;t load this page
      </h1>
      <p className="mt-1.5 text-muted">{error.message || "The API didn't answer."}</p>
      <button type="button" onClick={reset} className="btn btn-secondary mt-4">
        Try again
      </button>
    </section>
  );
}
