import "server-only";
import { apiOrNull } from "./api";
import type { Period } from "./types";

/**
 * The months that have orders, and the one to show: the requested month if
 * it exists, otherwise the busiest (the same default the API uses).
 */
export async function resolvePeriod(requested: string | string[] | undefined) {
  const periods = (await apiOrNull<Period[]>("/recon/periods")) ?? [];
  const wanted = typeof requested === "string" ? requested : undefined;
  const busiest = [...periods].sort((a, b) => b.orders - a.orders)[0];
  const current = periods.find((p) => p.label === wanted) ?? busiest;
  return { periods, current: current?.label };
}
