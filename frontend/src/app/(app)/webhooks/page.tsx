import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, OrderLink, PageHeader, right, Skeleton, Stat, Table, td, tdNum } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime, gatewayName, num, rupees, sentence } from "@/lib/format";
import type { WebhookEvent, WebhookRejection, WebhookSummary } from "@/lib/types";

export const metadata: Metadata = { title: "Webhooks · Payment reconciliation" };

export default function WebhooksPage({ searchParams }: PageProps<"/webhooks">) {
  return (
    <>
      <PageHeader
        title="Webhooks"
        subtitle="Gateway events received at /webhooks/payments. Each is checked against its HMAC signature, stored once, and used in the order it happened, not the order it arrived."
      />
      <Suspense fallback={<Skeleton className="h-[28rem]" />}>
        <Webhooks searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const REASONS: Record<string, string> = {
  bad_signature: "Signature doesn't match (forged or wrong secret)",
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
    api<WebhookRejection[]>("/webhooks/rejections?limit=20"),
  ]);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Events stored" value={num(summary.events)} note={`From ${num(summary.deliveries)} deliveries`} />
        <Stat label="Repeats ignored" value={num(summary.duplicateDeliveries)} note="Same event id, or same event under a new id" />
        <Stat label="Arrived out of order" value={num(summary.arrivedOutOfOrder)} note="Fewest events that would have to move to restore time order" />
        <Stat label="Rejected" value={num(summary.rejected.total)} note="Never stored or used" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="By type">
          {summary.byType.length === 0 ? (
            <p className="text-sm text-ink-2">No events yet.</p>
          ) : (
            <Table head={["Type", right("Events")]}>
              {summary.byType.map((t) => (
                <tr key={t.type}>
                  <td className={`${td} font-mono text-xs`}>{t.type}</td>
                  <td className={tdNum}>{num(t.count)}</td>
                </tr>
              ))}
            </Table>
          )}
          <p className="mt-7 text-xs text-ink-2">
            Events happened {dateTime(summary.firstEventAt)} to {dateTime(summary.lastEventAt)}. Last delivery {dateTime(summary.lastReceivedAt)}.
            {summary.unusable > 0 ? ` ${num(summary.unusable)} genuine events couldn't be used and were set aside.` : ""}
          </p>
        </Card>

        <Card title="Rejected requests">
          {rejections.length === 0 ? (
            <p className="text-sm text-ink-2">None.</p>
          ) : (
            <Table head={["When", "Claimed event", "Why"]}>
              {rejections.map((r) => (
                <tr key={r.id}>
                  <td className={`${td} whitespace-nowrap`}>{dateTime(r.receivedAt)}</td>
                  <td className={`${td} font-mono text-xs`}>{r.claimedEventId ?? "–"}</td>
                  <td className={td}>{REASONS[r.reason] ?? sentence(r.reason)}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>

      <Card
        title={q ? `Events for ${q}` : "Latest events"}
        aside={
          <form className="flex items-center gap-2">
            <input
              name="q"
              defaultValue={q ?? ""}
              placeholder="Order, payment, refund or event id"
              aria-label="Search events"
              className="w-64 rounded-md border border-hairline bg-surface px-2 py-1 text-sm text-ink"
            />
            <button type="submit" className="rounded-md border border-hairline px-3 py-1 text-sm hover:bg-surface-2">
              Search
            </button>
            {q ? (
              <Link href="/webhooks" className="text-sm hover:text-ink">
                Clear
              </Link>
            ) : null}
          </form>
        }
      >
        {events.length === 0 ? (
          <p className="text-sm text-ink-2">{q ? "No events match." : "No events yet."}</p>
        ) : (
          <Table head={["Received", "Type", "Order", "Payment or refund", right("Amount"), "Happened", right("Deliveries")]}>
            {events.map((e) => (
              <tr key={e.id}>
                <td className={`${td} whitespace-nowrap`}>{dateTime(e.receivedAt)}</td>
                <td className={td}>
                  <span className="font-mono text-xs">{e.type}</span>
                  {e.error ? <p className="text-xs text-critical-ink">{e.error}</p> : null}
                </td>
                <td className={td}>
                  <OrderLink orderId={e.orderId} />
                </td>
                <td className={`${td} font-mono text-xs`}>
                  {e.refundId ?? e.paymentId ?? "–"}
                  {e.gateway ? <span className="ml-1 font-sans text-ink-2">({gatewayName(e.gateway)})</span> : null}
                </td>
                <td className={tdNum}>{e.amountPaise === null ? "–" : rupees(e.amountPaise)}</td>
                <td className={`${td} whitespace-nowrap`}>{dateTime(e.occurredAt)}</td>
                <td className={tdNum}>{e.deliveries}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
