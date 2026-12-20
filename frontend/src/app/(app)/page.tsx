import Link from "next/link";
import { Suspense } from "react";
import { PeriodSelect } from "@/components/period-select";
import { Card, NoDataYet, PageHeader, right, SeverityLabel, Skeleton, Stat, StatusText, Table, td, tdNum } from "@/components/ui";
import { api, apiOrNull } from "@/lib/api";
import { dateTime, day, monthName, num, rupees } from "@/lib/format";
import { resolvePeriod } from "@/lib/periods";
import type { ReconSummary, WebhookSummary } from "@/lib/types";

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

  const [summary, webhooks] = await Promise.all([
    apiOrNull<ReconSummary>(`/recon/summary?period=${current}`),
    api<WebhookSummary>("/webhooks/summary"),
  ]);
  if (!summary) return <NoDataYet />;
  const { waterfall: w, tieOut, stats } = summary;

  return (
    <>
      <PageHeader
        title={monthName(current)}
        subtitle={`Orders placed in ${monthName(current)} (India time), followed into the bank. Files run to ${day(summary.asOf)}.`}
        actions={<PeriodSelect periods={periods} current={current} />}
      />

      <section aria-labelledby="received" className="rounded-lg border border-hairline bg-surface px-6 py-5">
        <p id="received" className="text-sm text-ink-2">
          Received in the bank
        </p>
        <p className="mt-1 text-5xl font-semibold tracking-tight">{rupees(w.receivedPaise)}</p>
        <p className="mt-2 text-sm text-ink-2">
          of {rupees(w.expectedPaise)} expected, from {num(stats.ordersInPeriod)} orders placed.{" "}
          {tieOut.balanced ? (
            <StatusText tone="good">Ties out to the paisa against the bank</StatusText>
          ) : (
            <StatusText tone="critical">Off by {rupees(Math.abs(tieOut.differencePaise))} against the bank</StatusText>
          )}
        </p>
      </section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Still on its way" value={rupees(w.inTransitPaise)} note="Inside the normal payout or remittance window" />
        <Stat label="Stuck" value={rupees(w.stuckPaise)} note="Overdue, missing from the bank, or short" />
        <Stat
          label="Exceptions"
          value={num(summary.exceptionCount)}
          note={
            <Link href={`/exceptions?period=${current}`} className="text-accent-ink underline-offset-2 hover:underline">
              {rupees(summary.exceptionAmountPaise)} involved
            </Link>
          }
        />
        <Stat label="Fees and GST" value={rupees(w.feesPaise)} note={`Deducted by the gateways from ${num(stats.payoutBatches)} payouts`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card title="Where the money went" className="lg:col-span-3">
          <MoneyFlow summary={summary} />
        </Card>
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Card title="Bank tie-out">
            <TieOutCard summary={summary} />
          </Card>
          <Card title="Webhooks" aside={<Link href="/webhooks" className="text-accent-ink hover:underline">Details</Link>}>
            <WebhookCard webhooks={webhooks} fromWebhooksOnly={stats.paymentsFromWebhooksOnly} />
          </Card>
        </div>
      </div>

      <Card title="Exceptions by type" aside={<Link href={`/exceptions?period=${current}`} className="text-accent-ink hover:underline">All exceptions</Link>}>
        {summary.exceptionsByType.length === 0 ? (
          <p className="text-sm text-ink-2">No exceptions this month.</p>
        ) : (
          <Table head={["Severity", "Issue", right("Count"), right("Amount")]}>
            {summary.exceptionsByType.map((g) => (
              <tr key={g.type} className="hover:bg-surface-2">
                <td className={td}>
                  <SeverityLabel severity={g.severity} />
                </td>
                <td className={td}>
                  <Link href={`/exceptions?period=${current}&type=${g.type}`} className="hover:underline">
                    {g.title}
                  </Link>
                </td>
                <td className={tdNum}>{num(g.count)}</td>
                <td className={tdNum}>{rupees(g.amountPaise)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}

/**
 * Expected money, step by step, down to what the bank received. One row per
 * bucket in waterfall order; bar length is the share of all money in play.
 * Received is the accent, stuck money is the one state colour, the rest grey.
 */
function MoneyFlow({ summary }: { summary: ReconSummary }) {
  const w = summary.waterfall;
  const whole = w.expectedPaise + w.extraCollectedPaise;
  const rows: Array<{ label: string; note: string; sign: "+" | "−" | "="; paise: number; tone: "muted" | "accent" | "critical" }> = [
    { label: "Expected", note: "Prepaid orders the store marks paid, and delivered COD orders", sign: "=", paise: w.expectedPaise, tone: "muted" },
    { label: "Extra collected", note: "Duplicate charges, overcharges, payments for unknown orders", sign: "+", paise: w.extraCollectedPaise, tone: "muted" },
    { label: "Never collected", note: "Orders marked paid whose payment failed, and undercharges", sign: "−", paise: w.notCollectedPaise, tone: "muted" },
    { label: "Fees and GST", note: "Deducted by Razorpay and Cashfree", sign: "−", paise: w.feesPaise, tone: "muted" },
    { label: "Refunds", note: "Deducted from payouts", sign: "−", paise: w.refundsPaise, tone: "muted" },
    { label: "Chargebacks", note: "Disputes lost, deducted from payouts", sign: "−", paise: w.chargebacksPaise, tone: "muted" },
    { label: "Stuck", note: "Overdue: not paid out, missing from the bank, remitted short, not remitted", sign: "−", paise: w.stuckPaise, tone: "critical" },
    { label: "Still on its way", note: "Inside its normal window", sign: "−", paise: w.inTransitPaise, tone: "muted" },
    { label: "Received", note: "Credited in the bank statement", sign: "=", paise: w.receivedPaise, tone: "accent" },
  ];
  const fill = { muted: "bg-muted-bar", accent: "bg-accent", critical: "bg-critical" };
  return (
    <ol className="flex flex-col">
      {rows.map((r) => {
        const share = whole > 0 ? r.paise / whole : 0;
        return (
          <li
            key={r.label}
            className={`grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 py-2.5 ${r.label === "Received" ? "mt-1 border-t border-axis" : "border-b border-hairline last:border-0"}`}
          >
            <div>
              <span className="font-medium">{r.label}</span>
              {r.tone === "critical" && r.paise > 0 ? <span className="ml-2 text-xs font-medium text-critical-ink">needs action</span> : null}
              <p className="text-xs text-ink-2">{r.note}</p>
            </div>
            <div className="figures text-right whitespace-nowrap">
              <span className="mr-1 text-ink-2">{r.sign === "=" ? "" : r.sign}</span>
              {rupees(r.paise)}
            </div>
            <div className="col-span-2 h-2 rounded-full bg-track" title={`${(share * 100).toFixed(1)}% of ${rupees(whole)}`}>
              <div className={`h-2 rounded-full ${fill[r.tone]}`} style={{ width: r.paise > 0 ? `max(${share * 100}%, 3px)` : 0 }} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function TieOutCard({ summary }: { summary: ReconSummary }) {
  const t = summary.tieOut;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="text-ink-2">Received is worked out twice; the two must agree.</p>
      <dl className="figures grid grid-cols-[1fr_auto] gap-x-4 gap-y-2">
        <dt>Following each order&rsquo;s money</dt>
        <dd className="text-right">{rupees(t.receivedPerLedgerPaise)}</dd>
        <dt>Bank credits matched to the month&rsquo;s payouts and remittances</dt>
        <dd className="text-right">{rupees(t.receivedPerBankPaise)}</dd>
        <div aria-hidden className="col-span-2 border-t border-hairline" />
        <dt className="font-medium">Difference</dt>
        <dd className="text-right font-medium">{rupees(t.differencePaise)}</dd>
      </dl>
      {t.balanced ? <StatusText tone="good">Balanced</StatusText> : <StatusText tone="critical">Not balanced</StatusText>}
      <p className="text-xs text-ink-2">
        {num(summary.stats.bankCreditsMatched)} bank credits matched by UTR or remittance reference
        {summary.stats.bankCreditsUnmatched > 0 ? `, ${num(summary.stats.bankCreditsUnmatched)} unmatched` : ""}.
      </p>
    </div>
  );
}

function WebhookCard({ webhooks, fromWebhooksOnly }: { webhooks: WebhookSummary; fromWebhooksOnly: number }) {
  if (webhooks.events === 0) return <p className="text-sm text-ink-2">No webhook events received yet.</p>;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <dl className="figures grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5">
        <dt>Events stored</dt>
        <dd className="text-right">{num(webhooks.events)}</dd>
        <dt>Repeat deliveries ignored</dt>
        <dd className="text-right">{num(webhooks.duplicateDeliveries)}</dd>
        <dt>Arrived out of order</dt>
        <dd className="text-right">{num(webhooks.arrivedOutOfOrder)}</dd>
        <dt>Rejected (bad signature or body)</dt>
        <dd className="text-right">{num(webhooks.rejected.total)}</dd>
      </dl>
      <p className="text-xs text-ink-2">
        {fromWebhooksOnly > 0 ? `${num(fromWebhooksOnly)} payments this month are known only from webhooks. ` : ""}
        Last received {dateTime(webhooks.lastReceivedAt)}.
      </p>
    </div>
  );
}

function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <Skeleton className="h-10 w-64" />
      <Skeleton className="h-32" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-96" />
    </div>
  );
}
