import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DownloadIcon } from "@/components/icons";
import { PeriodSelect } from "@/components/period-select";
import { Id, NoDataYet, num as numCol, OrderLink, PageHeader, Panel, PanelSkeleton, SeverityLabel, Skeleton, StatusText, Table } from "@/components/ui";
import { api } from "@/lib/api";
import { monthName, num, rupees } from "@/lib/format";
import { nextStep } from "@/lib/issues";
import { resolvePeriod } from "@/lib/periods";
import type { ReconException, ReconSummary, Severity } from "@/lib/types";

export const metadata: Metadata = { title: "Exceptions · Payment reconciliation" };

// The list to work through: "which problems do I chase first?" Most urgent and
// largest first, each with its order, the reference that identifies it, the
// money at stake and the reason in one sentence.

export default function ExceptionsPage({ searchParams }: PageProps<"/exceptions">) {
  return (
    <Suspense fallback={<ExceptionsSkeleton />}>
      <Exceptions searchParams={searchParams} />
    </Suspense>
  );
}

const one = (value: string | string[] | undefined) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
const SEVERITIES: Severity[] = ["high", "medium", "low"];
const SEVERITY_NAME: Record<Severity, string> = { high: "High", medium: "Medium", low: "Low" };

async function Exceptions({ searchParams }: Pick<PageProps<"/exceptions">, "searchParams">) {
  const params = await searchParams;
  const { periods, current } = await resolvePeriod(params.period);
  if (!current) return <NoDataYet title="Exceptions" />;

  const type = one(params.type);
  const severity = SEVERITIES.find((s) => s === one(params.severity));
  const q = one(params.q);
  const query = new URLSearchParams({ period: current });
  if (type) query.set("type", type);
  if (severity) query.set("severity", severity);
  if (q) query.set("q", q);

  // The summary supplies the issue types and the counts for the filters; both are cached by the API.
  const [exceptions, summary] = await Promise.all([
    api<ReconException[]>(`/recon/exceptions?${query}`),
    api<ReconSummary>(`/recon/summary?period=${current}`),
  ]);
  const total = exceptions.reduce((sum, e) => sum + e.amountPaise, 0);
  const filtered = Boolean(type || severity || q);
  const bySeverity = (s: Severity) => summary.exceptionsByType.filter((g) => g.severity === s).reduce((n, g) => n + g.count, 0);

  /** The current filters with one changed, as a link. */
  const href = (change: Record<string, string | undefined>) => {
    const next = new URLSearchParams({ period: current });
    const merged = { type, severity, q, ...change };
    for (const [k, v] of Object.entries(merged)) if (v) next.set(k, v);
    return `/exceptions?${next}`;
  };

  return (
    <>
      <PageHeader
        title="Exceptions"
        subtitle={
          <>
            {monthName(current)}: {num(summary.exceptionCount)} found,{" "}
            <span className="figures">{rupees(summary.exceptionAmountPaise)}</span> involved. Most urgent and largest first.
          </>
        }
        actions={
          <>
            <PeriodSelect periods={periods} current={current} />
            <a href={`/api/exceptions-csv?period=${current}`} className="btn btn-primary" download>
              <DownloadIcon />
              Download exceptions.csv
            </a>
          </>
        }
      />

      {/* One row of filters: severity as a segmented control, then issue and search. */}
      <form className="flex flex-wrap items-center gap-3" role="search" aria-label="Filter exceptions">
        <input type="hidden" name="period" value={current} />
        {severity ? <input type="hidden" name="severity" value={severity} /> : null}
        <nav aria-label="Severity" className="flex h-9 items-center rounded-md bg-secondary p-0.5">
          {[undefined, ...SEVERITIES].map((s) => {
            const count = s ? bySeverity(s) : summary.exceptionCount;
            if (s && count === 0) return null;
            const selected = s === severity;
            return (
              <Link
                key={s ?? "all"}
                href={href({ severity: s })}
                aria-current={selected ? "true" : undefined}
                className={`figures flex h-8 items-center gap-1.5 rounded-[5px] px-3 text-sm font-medium transition-colors ${selected ? "bg-surface text-ink" : "text-muted hover:text-ink"}`}
              >
                {s ? SEVERITY_NAME[s] : "All"}
                <span className="font-normal text-muted">{num(count)}</span>
              </Link>
            );
          })}
        </nav>
        <select name="type" defaultValue={type ?? ""} aria-label="Issue" className="input max-w-full pr-8 sm:w-72">
          <option value="">Every issue</option>
          {summary.exceptionsByType.map((g) => (
            <option key={g.type} value={g.type}>
              {g.title} ({g.count})
            </option>
          ))}
        </select>
        <input
          name="q"
          type="search"
          defaultValue={q ?? ""}
          aria-label="Search"
          placeholder="Order, payment, payout or AWB"
          className="input min-w-0 flex-1 basis-56"
        />
        <button type="submit" className="btn btn-secondary">
          Apply
        </button>
        {filtered ? (
          <Link href={`/exceptions?period=${current}`} className="link text-sm text-muted hover:text-ink">
            Clear filters
          </Link>
        ) : null}
      </form>

      <Panel
        id="list"
        title={filtered ? `${num(exceptions.length)} of ${num(summary.exceptionCount)} exceptions` : `${num(exceptions.length)} ${exceptions.length === 1 ? "exception" : "exceptions"}`}
        aside={<span className="figures">{rupees(total)} involved</span>}
        flush
      >
        {exceptions.length === 0 ? (
          <div className="px-5 pb-3">
            {filtered ? (
              <p className="text-muted">Nothing matches these filters.</p>
            ) : (
              <StatusText tone="good">No exceptions this month: every order&rsquo;s money is accounted for.</StatusText>
            )}
          </div>
        ) : (
          <>
            {/* Desktop and tablet: a table. */}
            <div className="hidden lg:block">
              <Table head={["Severity", "Issue", "Order", "Reference", numCol("Amount"), "Why"]} minWidth={980}>
                {exceptions.map((e) => {
                  const step = nextStep(e.type);
                  return (
                    <tr key={e.id}>
                      <td className="w-28">
                        <SeverityLabel severity={e.severity} />
                      </td>
                      <td className="w-56">
                        <p className="font-medium">{e.title}</p>
                        {step ? <p className="mt-0.5 text-xs text-muted">{step}</p> : null}
                      </td>
                      <td className="whitespace-nowrap">
                        <OrderLink orderId={e.orderId} />
                      </td>
                      <td className="whitespace-nowrap">{e.reference ? <Id className="text-muted">{e.reference}</Id> : <span className="text-muted">–</span>}</td>
                      <td className="num font-medium">{rupees(e.amountPaise)}</td>
                      <td className="min-w-72 text-muted">{e.explanation}</td>
                    </tr>
                  );
                })}
              </Table>
            </div>

            {/* Phone: two-line rows, the issue and the money first, the rest under it. */}
            <ul className="flex flex-col lg:hidden">
              {exceptions.map((e) => (
                <li key={e.id} className="border-t border-rule px-4 py-3 first:border-t-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="font-medium">{e.title}</p>
                    <p className="figures font-medium whitespace-nowrap">{rupees(e.amountPaise)}</p>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
                    <SeverityLabel severity={e.severity} />
                    {e.orderId ? <OrderLink orderId={e.orderId} /> : null}
                    {e.reference ? <Id className="break-all text-muted">{e.reference}</Id> : null}
                  </div>
                  <p className="mt-1.5 text-[13px] leading-[19px] text-muted">{e.explanation}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
    </>
  );
}

function ExceptionsSkeleton() {
  return (
    <>
      <div className="mb-3 flex flex-col gap-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-5 w-[min(480px,90%)]" />
      </div>
      <Skeleton className="h-9 w-[min(720px,100%)]" />
      <PanelSkeleton title="Exceptions" rows={10} />
    </>
  );
}
