import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Dash, Id, Kpi, KpiStrip, num as numCol, OrderLink, PageHeader, Panel, PanelSkeleton, Skeleton, Table } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime, gatewayName, num, rupees, sentence, day } from "@/lib/format";
import type { WebhookEvent, WebhookRejection, WebhookSummary } from "@/lib/types";

export const metadata: Metadata = { title: "Webhooks · Payment reconciliation" };

// "Are the gateways' events arriving, and was anything turned away?" Every
// delivery is accounted for in the strip; the log below is searchable by any id.

export default function WebhooksPage({ searchParams }: PageProps<"/webhooks">) {
  return (
    <Suspense fallback={<WebhooksSkeleton />}>
      <Webhooks searchParams={searchParams} />
    </Suspense>
  );
}

const REASONS: Record<string, string> = {
  bad_signature: "Signature doesn't match (forged, or the wrong secret)",
  missing_signature: "No signature",
  malformed_signature: "Signature isn't a hex HMAC",
  invalid_body: "Signed, but the body isn't a JSON event",
  event_id_mismatch: "X-Event-Id header differs from the signed body",
  not_json: "Not sent as JSON",
};

async function Webhooks({ searchParams }: Pick<PageProps<"/webhooks">, "searchParams">) {
  const { q: rawQ } = await searchParams;
  const q = typeof rawQ === "string" && rawQ.trim() ? rawQ.trim() : undefined;
  const [summary, events, rejections] = await Promise.all([
    api<WebhookSummary>("/webhooks/summary"),
    api<WebhookEvent[]>(`/webhooks/events?limit=50${q ? `&q=${encodeURIComponent(q)}` : ""}`),
    api<WebhookRejection[]>("/webhooks/rejections?limit=5"),
  ]);
  const maxType = Math.max(1, ...summary.byType.map((t) => t.count));
  const reasonCount = (reason: string) => summary.rejected.byReason.find((r) => r.reason === reason)?.count ?? 0;
  const otherReasons = summary.rejected.byReason.filter((r) => !(r.reason in REASONS));

  return (
    <>
      <PageHeader
        title="Webhooks"
        subtitle={
          summary.events === 0 && summary.rejected.total === 0
            ? "No gateway events yet. Payments still reconcile from the month's files."
            : `Gateway events from ${day(summary.firstEventAt)} to ${day(summary.lastEventAt)}. Last delivery ${dateTime(summary.lastReceivedAt)}.`
        }
      />

      <KpiStrip label="Deliveries">
        <Kpi label="Events stored" value={num(summary.events)} note={`Once each, from ${num(summary.deliveries)} deliveries`} />
        <Kpi label="Repeats ignored" value={num(summary.duplicateDeliveries)} note="Same event delivered again" tone={summary.duplicateDeliveries ? undefined : "muted"} />
        <Kpi label="Arrived out of order" value={num(summary.arrivedOutOfOrder)} note="Applied in the order they happened" tone={summary.arrivedOutOfOrder ? undefined : "muted"} />
        <Kpi label="Turned away" value={num(summary.rejected.total)} note="Failed the signature check; never used" tone={summary.rejected.total ? "negative" : "muted"} />
      </KpiStrip>

      {/* One card, two columns: what came in, and what was refused. */}
      <section aria-label="Events by type and refused requests" className="grid rounded-lg border border-border bg-surface md:grid-cols-2">
        <div className="px-5 pt-4 pb-5">
          <h2 className="text-base font-medium">By type</h2>
          {summary.byType.length === 0 ? (
            <p className="mt-3 text-muted">No events yet.</p>
          ) : (
            // A bar list: the event type over a bar sized to its count, the count just past the bar's end.
            <ul className="mt-3 flex flex-col gap-2.5">
              {summary.byType.map((t, i) => (
                <li key={t.type}>
                  <Id>{t.type}</Id>
                  <div className="mt-1 flex items-center gap-2">
                    <div
                      aria-hidden
                      className={`h-2 min-w-1 rounded-sm ${i === 0 ? "bg-chart-ink" : "bg-chart-muted"}`}
                      style={{ width: `${(t.count / maxType) * 85}%` }}
                    />
                    <span className="figures text-[13px]">{num(t.count)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {summary.unusable > 0 ? (
            <p className="mt-4 text-[13px] text-muted">{num(summary.unusable)} genuine events couldn&rsquo;t be used and were set aside.</p>
          ) : null}
        </div>

        <div className="border-t border-border px-5 pt-4 pb-5 md:border-t-0 md:border-l">
          <h2 className="text-base font-medium">Turned away</h2>
          <ul className="figures mt-3 flex flex-col">
            {[...Object.keys(REASONS), ...otherReasons.map((r) => r.reason)].map((reason) => {
              const count = reasonCount(reason);
              return (
                <li key={reason} className="flex items-baseline justify-between gap-4 border-t border-rule py-1.5 first:border-t-0 first:pt-0">
                  <span className={count ? "" : "text-muted"}>{REASONS[reason] ?? sentence(reason)}</span>
                  <span className={count ? "font-medium text-negative" : "text-muted"}>{num(count)}</span>
                </li>
              );
            })}
          </ul>
          {rejections[0] ? (
            <p className="mt-3 text-[13px] text-muted">
              Latest: {rejections[0].claimedEventId ? <Id>{rejections[0].claimedEventId}</Id> : "no event id"}, {dateTime(rejections[0].receivedAt)}.
            </p>
          ) : null}
        </div>
      </section>

      <Panel
        id="log"
        title={q ? `Events for ${q}` : `Latest ${num(events.length)} events`}
        flush
        aside={
          <form role="search" className="flex flex-wrap items-center gap-2">
            <input
              name="q"
              type="search"
              defaultValue={q ?? ""}
              placeholder="Order, payment, refund or event id"
              aria-label="Search events"
              className="input w-64 max-w-full text-ink"
            />
            <button type="submit" className="btn btn-secondary">
              Search
            </button>
            {q ? (
              <Link href="/webhooks" className="link text-muted hover:text-ink">
                Clear
              </Link>
            ) : null}
          </form>
        }
      >
        {events.length === 0 ? (
          <p className="px-5 pb-3 text-muted">{q ? "No events match." : "No events yet."}</p>
        ) : (
          <>
            <div className="hidden md:block">
              <Table head={["Received", "Type", "Order", "Payment or refund", numCol("Amount"), "Happened", numCol("Deliveries")]} minWidth={940}>
                {events.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap">{dateTime(e.receivedAt)}</td>
                    <td>
                      <Id>{e.type}</Id>
                      {e.error ? <p className="text-xs text-negative">{e.error}</p> : null}
                    </td>
                    <td>
                      <OrderLink orderId={e.orderId} />
                    </td>
                    <td>
                      {e.refundId ?? e.paymentId ? <Id className="text-muted">{e.refundId ?? e.paymentId}</Id> : <Dash />}
                      {e.gateway ? <span className="ml-2 text-xs text-muted">{gatewayName(e.gateway)}</span> : null}
                    </td>
                    <td className="num">{e.amountPaise === null ? <Dash /> : rupees(e.amountPaise)}</td>
                    <td className="whitespace-nowrap text-muted">{dateTime(e.occurredAt)}</td>
                    <td className={`num ${e.deliveries > 1 ? "font-medium" : "text-muted"}`}>{e.deliveries}</td>
                  </tr>
                ))}
              </Table>
            </div>
            <ul className="flex flex-col md:hidden">
              {events.map((e) => (
                <li key={e.id} className="border-t border-rule px-4 py-3 first:border-t-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <Id>{e.type}</Id>
                    <span className="figures">{e.amountPaise === null ? <Dash /> : rupees(e.amountPaise)}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-muted">
                    {e.orderId ? <OrderLink orderId={e.orderId} /> : null}
                    <span>{dateTime(e.receivedAt)}</span>
                    {e.deliveries > 1 ? <span>{e.deliveries} deliveries</span> : null}
                  </div>
                  {e.error ? <p className="mt-1 text-xs text-negative">{e.error}</p> : null}
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
    </>
  );
}

function WebhooksSkeleton() {
  return (
    <>
      <div className="mb-3 flex flex-col gap-2">
        <Skeleton className="h-8 w-36" />
        <Skeleton className="h-5 w-[min(560px,90%)]" />
      </div>
      <Skeleton className="h-[98px] w-full rounded-lg" />
      <PanelSkeleton rows={5} />
      <PanelSkeleton title="Latest events" rows={8} />
    </>
  );
}
