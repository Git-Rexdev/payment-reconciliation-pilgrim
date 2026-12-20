"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { monthName } from "@/lib/format";
import type { Period } from "@/lib/types";

/** Switches the month in the URL (?period=2026-11), keeping the other filters. */
export function PeriodSelect({ periods, current }: { periods: Period[]; current: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  if (periods.length < 2) return null;
  return (
    <label className="flex items-center gap-2 text-sm text-ink-2">
      Month
      <select
        className="rounded-md border border-hairline bg-surface px-2 py-1.5 text-ink"
        value={current}
        onChange={(e) => {
          const next = new URLSearchParams(searchParams);
          next.set("period", e.target.value);
          router.push(`${pathname}?${next}`);
        }}
      >
        {periods.map((p) => (
          <option key={p.label} value={p.label}>
            {monthName(p.label)} ({p.orders.toLocaleString("en-IN")} orders)
          </option>
        ))}
      </select>
    </label>
  );
}
