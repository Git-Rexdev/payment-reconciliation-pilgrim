import Link from "next/link";
import { Suspense } from "react";
import { ChevronRightIcon } from "@/components/icons";
import { MoneyBridge } from "@/components/money-bridge";
import { PeriodSelect } from "@/components/period-select";
import { NoDataYet, num as numCol, PageHeader, Panel, PanelSkeleton, SeverityLabel, Skeleton, StatusText, Table } from "@/components/ui";
import { api, apiOrNull } from "@/lib/api";
import { dateTime, day, monthName, num, pct, rupees } from "@/lib/format";
import { nextStep } from "@/lib/issues";
import { resolvePeriod } from "@/lib/periods";
import type { ReconException, ReconSummary, WebhookSummary } from "@/lib/types";

// The overview answers one question: did this month's money reach the bank,
// and what didn't? The bridge from expected to received is the biggest thing
// on it; the finding (what is overdue, and the largest single item) is the line
// under the title, next to the button that opens the exceptions to chase.

export default function OverviewPage({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <Overview searchParams={searchParams} />
    </Suspense>
  );
}

async function Overview({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  const { period } = await searchParams;
  const { periods, current } = await resolvePeriod(period);
  if (!current) return <NoDataYet />;

  const [summary, exceptions, webhooks] = await Promise.all([
    apiOrNull<ReconSummary>(`/recon/summary?period=${current}`),
    apiOrNull<ReconException[]>(`/recon/exceptions?period=${current}`),
    api<WebhookSummary>("/webhooks/summary"),
  ]);
  if (!summary) return <NoDataYet />;
  const { waterfall: w, stats } = summary;
  const exceptionsHref = `/exceptions?period=${current}`;

  return (
    <>
      <PageHeader
        title={monthName(current)}
        subtitle={<Finding summary={summary} top={exceptions?.[0]} />}
        actions={
          <>
            <PeriodSelect periods={periods} current={current} />
            {summary.exceptionCount > 0 ? (
              <Link href={exceptionsHref} className="btn btn-primary">
                Review {num(summary.exceptionCount)} {summary.exceptionCount === 1 ? "exception" : "exceptions"}
              </Link>
            ) : null}
          </>
        }
      />

      {/* 8 + 4 of 12 columns: the bridge, and beside it the two checks that it can be trusted. */}
      <div className="grid gap-3 lg:grid-cols-12">
        <section aria-labelledby="received-title" className="rounded-lg border border-border bg-surface px-5 pt-5 pb-5 lg:col-span-8">
          <h2 id="received-title" className="flex items-center gap-2 text-[13px] text-muted">
            <span aria-hidden className="inline-block size-2.5 bg-hue" />
            Received in the bank
          </h2>
          <p className="figures mt-1 text-[34px] leading-10 font-bold tracking-[-0.02em]">{rupees(w.receivedPaise)}</p>
          <p className="mt-1 text-muted">
            {pct(w.receivedPaise, w.expectedPaise)} of {rupees(w.expectedPaise)} expected, from {num(stats.ordersInPeriod)} orders:{" "}
            {num(stats.prepaidOrders)} prepaid, {num(stats.codOrders)} cash on delivery
            {stats.zeroValueOrders > 0 ? `, ${num(stats.zeroValueOrders)} with nothing to pay` : ""}.
          </p>
          <div className="mt-5">
            <MoneyBridge waterfall={w} />
          </div>
        </section>

        <div className="flex flex-col gap-3 lg:col-span-4">
          <TieOut summary={summary} />
          <Webhooks webhooks={webhooks} fromWebhooksOnly={stats.paymentsFromWebhooksOnly} />
        </div>
      </div>

      <Panel
        id="by-type"
        title="Exceptions by type"
        flush
        aside={
          summary.exceptionCount > 0 ? (
            <span className="figures">
              {num(summary.exceptionCount)} found, {rupees(summary.exceptionAmountPaise)} involved
            </span>
          ) : null
        }
      >
        {summary.exceptionsByType.length === 0 ? (
          <div className="px-5 pb-3">
            <StatusText tone="good">No exceptions this month: every order&rsquo;s money is accounted for.</StatusText>
          </div>
        ) : (
          <>
            <div className="hidden md:block">
              <Table head={["Severity", "Issue", "Next step", numCol("Count"), numCol("Amount")]} minWidth={720}>
                {summary.exceptionsByType.map((g) => (
                  <tr key={g.type}>
                    <td className="w-28">
                      <SeverityLabel severity={g.severity} />
                    </td>
                    <td>
                      <Link href={`${exceptionsHref}&type=${g.type}`} className="link inline-flex items-center gap-1">
                        {g.title}
                        <ChevronRightIcon size={12} className="text-muted" />
                      </Link>
                    </td>
                    <td className="text-muted">{nextStep(g.type) ?? "–"}</td>
                    <td className="num">{num(g.count)}</td>
                    <td className="num">{rupees(g.amountPaise)}</td>
                  </tr>
                ))}
              </Table>
            </div>
            {/* Phone: the issue and its money on line one, severity, count and next step under it. */}
            <ul className="flex flex-col md:hidden">
              {summary.exceptionsByType.map((g) => (
                <li key={g.type} className="border-t border-rule px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <Link href={`${exceptionsHref}&type=${g.type}`} className="link">
                      {g.title}
                    </Link>
                    <span className="figures whitespace-nowrap">{rupees(g.amountPaise)}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
                    <SeverityLabel severity={g.severity} />
                    <span className="figures">{num(g.count)} found</span>
                    {nextStep(g.type) ? <span>{nextStep(g.type)}</span> : null}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
    </>
  );
}

/** The line under the title: what is overdue, and the single largest problem. */
function Finding({ summary, top }: { summary: ReconSummary; top?: ReconException }) {
  const stuck = summary.waterfall.stuckPaise;
  const asOf = ` Files run to ${day(summary.asOf)}.`;
  if (summary.exceptionCount === 0) return <>Every order&rsquo;s money is accounted for.{asOf}</>;
  return (
    <>
      {stuck > 0 ? (
        <>
          <span className="figures font-medium text-negative">{rupees(stuck)}</span> is overdue and needs chasing.
        </>
      ) : (
        "Nothing is overdue."
      )}
      {top ? (
        <>
          {" "}
          Largest single item: {top.title.charAt(0).toLowerCase() + top.title.slice(1)}, <span className="figures">{rupees(top.amountPaise)}</span>.
        </>
      ) : null}
      {asOf}
    </>
  );
}

function TieOut({ summary }: { summary: ReconSummary }) {
  const t = summary.tieOut;
  return (
    <Panel
      id="tie-out"
      title="Bank tie-out"
      aside={t.balanced ? <StatusText tone="good">Ties out</StatusText> : <StatusText tone="bad">Doesn&rsquo;t tie out</StatusText>}
    >
      <p className="text-muted">Received is worked out two ways, and the two must agree.</p>
      <dl className="figures mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4">
        <dt className="py-2">Following each order&rsquo;s money</dt>
        <dd className="py-2 text-right">{rupees(t.receivedPerLedgerPaise)}</dd>
        <dt className="border-t border-rule py-2">Bank credits for the month&rsquo;s payouts and remittances</dt>
        <dd className="border-t border-rule py-2 text-right">{rupees(t.receivedPerBankPaise)}</dd>
        <dt className="border-t border-border pt-2 font-medium">Difference</dt>
        <dd className={`border-t border-border pt-2 text-right font-bold ${t.balanced ? "" : "text-negative"}`}>{rupees(t.differencePaise)}</dd>
      </dl>
      {/* The bank side, counted: each payout and remittance batch should meet one bank credit. */}
      <dl className="figures mt-4 grid grid-cols-3 rounded-md bg-raised">
        {[
          ["Payouts", summary.stats.payoutBatches],
          ["Remittances", summary.stats.codRemittanceBatches],
          ["Credits matched", summary.stats.bankCreditsMatched],
        ].map(([label, value], i) => (
          <div key={label} className={`px-3 py-2.5 ${i > 0 ? "border-l border-border" : ""}`}>
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="mt-0.5 font-medium">{num(value as number)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-muted">
        Matched by UTR or remittance reference;{" "}
        {summary.stats.bankCreditsUnmatched > 0
          ? `${num(summary.stats.bankCreditsUnmatched)} bank ${summary.stats.bankCreditsUnmatched === 1 ? "credit" : "credits"} left unmatched.`
          : "no bank credit left unmatched."}
      </p>
    </Panel>
  );
}

function Webhooks({ webhooks, fromWebhooksOnly }: { webhooks: WebhookSummary; fromWebhooksOnly: number }) {
  const rows: Array<[string, number, boolean?]> = [
    ["Events stored", webhooks.events],
    ["Repeat deliveries ignored", webhooks.duplicateDeliveries],
    ["Arrived out of order", webhooks.arrivedOutOfOrder],
    ["Turned away (bad signature or body)", webhooks.rejected.total, true],
  ];
  return (
    <Panel
      id="webhooks"
      title="Webhooks"
      aside={
        <Link href="/webhooks" className="link inline-flex items-center gap-1 text-ink">
          Event log
          <ChevronRightIcon size={12} />
        </Link>
      }
    >
      {webhooks.events === 0 && webhooks.rejected.total === 0 ? (
        <p className="text-muted">No gateway events received yet. Payments still reconcile from the month&rsquo;s files.</p>
      ) : (
        <>
          <dl className="figures grid grid-cols-[minmax(0,1fr)_auto] gap-x-4">
            {rows.map(([label, value, bad], i) => (
              <div key={label} className="contents">
                <dt className={`py-2 ${i > 0 ? "border-t border-rule" : ""}`}>{label}</dt>
                <dd
                  className={`py-2 text-right ${i > 0 ? "border-t border-rule" : ""} ${bad && value > 0 ? "font-medium text-negative" : ""} ${value === 0 ? "text-muted" : ""}`}
                >
                  {num(value)}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-muted">
            {fromWebhooksOnly > 0 ? `${num(fromWebhooksOnly)} of this month’s payments are known only from webhooks. ` : ""}
            Last delivery {dateTime(webhooks.lastReceivedAt)}.
          </p>
        </>
      )}
    </Panel>
  );
}

function OverviewSkeleton() {
  return (
    <>
      <div className="mb-3 flex flex-col gap-2">
        <Skeleton className="h-8 w-52" />
        <Skeleton className="h-5 w-[min(560px,90%)]" />
      </div>
      <div className="grid gap-3 lg:grid-cols-12">
        <div className="rounded-lg border border-border bg-surface p-5 lg:col-span-8">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="mt-2 h-10 w-72" />
          <Skeleton className="mt-2 h-4 w-[80%]" />
          <div className="mt-6 flex flex-col gap-5">
            {Array.from({ length: 9 }, (_, i) => (
              <Skeleton key={i} className="h-7 w-full" />
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-3 lg:col-span-4">
          <PanelSkeleton title="Bank tie-out" rows={3} />
          <PanelSkeleton title="Webhooks" rows={4} />
        </div>
      </div>
      <PanelSkeleton title="Exceptions by type" rows={6} />
    </>
  );
}
