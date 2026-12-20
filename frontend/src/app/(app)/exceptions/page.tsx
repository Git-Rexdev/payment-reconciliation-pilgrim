import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PeriodSelect } from "@/components/period-select";
import { Card, NoDataYet, OrderLink, PageHeader, right, SeverityLabel, Skeleton, Table, td, tdNum } from "@/components/ui";
import { api } from "@/lib/api";
import { monthName, num, rupees } from "@/lib/format";
import { resolvePeriod } from "@/lib/periods";
import type { ReconException, ReconSummary } from "@/lib/types";

export const metadata: Metadata = { title: "Exceptions · Payment reconciliation" };

export default function ExceptionsPage({ searchParams }: PageProps<"/exceptions">) {
  return (
    <Suspense fallback={<Skeleton className="h-[32rem]" />}>
      <Exceptions searchParams={searchParams} />
    </Suspense>
  );
}

const one = (value: string | string[] | undefined) => (typeof value === "string" && value.trim() ? value.trim() : undefined);

async function Exceptions({ searchParams }: Pick<PageProps<"/exceptions">, "searchParams">) {
  const params = await searchParams;
  const { periods, current } = await resolvePeriod(params.period);
  if (!current) return <NoDataYet />;

  const type = one(params.type);
  const severity = one(params.severity);
  const q = one(params.q);
  const query = new URLSearchParams({ period: current });
  if (type) query.set("type", type);
  if (severity) query.set("severity", severity);
  if (q) query.set("q", q);

  // The summary supplies the issue types for the filter; both are cached by the API.
  const [exceptions, summary] = await Promise.all([
    api<ReconException[]>(`/recon/exceptions?${query}`),
    api<ReconSummary>(`/recon/summary?period=${current}`),
  ]);
  const total = exceptions.reduce((sum, e) => sum + e.amountPaise, 0);
  const filtered = Boolean(type || severity || q);

  return (
    <>
      <PageHeader
        title="Exceptions"
        subtitle={`${monthName(current)}: every problem found, most urgent and largest first.`}
        actions={
          <>
            <PeriodSelect periods={periods} current={current} />
            <a
              href={`/api/exceptions-csv?period=${current}`}
              className="rounded-md border border-hairline bg-surface px-3 py-1.5 text-sm hover:bg-surface-2"
            >
              Download exceptions.csv
            </a>
          </>
        }
      />

      <form className="flex flex-wrap items-end gap-3 rounded-lg border border-hairline bg-surface px-5 py-4 text-sm">
        <input type="hidden" name="period" value={current} />
        <label className="flex flex-col gap-1">
          <span className="text-ink-2">Issue</span>
          <select name="type" defaultValue={type ?? ""} className="rounded-md border border-hairline bg-surface px-2 py-1.5">
            <option value="">All issues</option>
            {summary.exceptionsByType.map((g) => (
              <option key={g.type} value={g.type}>
                {g.title} ({g.count})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-ink-2">Severity</span>
          <select name="severity" defaultValue={severity ?? ""} className="rounded-md border border-hairline bg-surface px-2 py-1.5">
            <option value="">Any</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </label>
        <label className="flex min-w-56 flex-1 flex-col gap-1">
          <span className="text-ink-2">Search</span>
          <input
            name="q"
            defaultValue={q ?? ""}
            placeholder="Order, payment, payout or AWB"
            className="rounded-md border border-hairline bg-surface px-2 py-1.5"
          />
        </label>
        <button type="submit" className="rounded-md bg-accent px-4 py-1.5 font-medium text-white hover:bg-accent-ink">
          Filter
        </button>
        {filtered ? (
          <Link href={`/exceptions?period=${current}`} className="py-1.5 text-ink-2 hover:text-ink">
            Clear
          </Link>
        ) : null}
      </form>

      <Card title={`${num(exceptions.length)} ${exceptions.length === 1 ? "exception" : "exceptions"}`} aside={`${rupees(total)} involved`}>
        {exceptions.length === 0 ? (
          <p className="text-sm text-ink-2">{filtered ? "Nothing matches these filters." : "No exceptions this month."}</p>
        ) : (
          <Table head={["Severity", "Issue", "Order", "Payment or reference", right("Amount"), "Why"]}>
            {exceptions.map((e) => (
              <tr key={e.id} className="hover:bg-surface-2">
                <td className={td}>
                  <SeverityLabel severity={e.severity} />
                </td>
                <td className={`${td} min-w-40`}>{e.title}</td>
                <td className={td}>
                  <OrderLink orderId={e.orderId} />
                </td>
                <td className={`${td} font-mono text-xs break-all`}>{e.reference ?? "–"}</td>
                <td className={tdNum}>{rupees(e.amountPaise)}</td>
                <td className={`${td} min-w-80 text-ink-2`}>{e.explanation}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
