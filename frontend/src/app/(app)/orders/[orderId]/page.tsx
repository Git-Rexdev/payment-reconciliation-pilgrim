import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, EmptyState, PageHeader, right, SeverityLabel, Skeleton, SourceRef, StatusText, Table, td, tdNum } from "@/components/ui";
import { apiOrNull } from "@/lib/api";
import { dateTime, day, gatewayName, rupees, sentence } from "@/lib/format";
import type { OrderTrail } from "@/lib/types";

export async function generateMetadata({ params }: PageProps<"/orders/[orderId]">): Promise<Metadata> {
  const { orderId } = await params;
  return { title: `${orderId} · Payment reconciliation` };
}

export default function OrderPage({ params }: PageProps<"/orders/[orderId]">) {
  return (
    <Suspense fallback={<Skeleton className="h-[32rem]" />}>
      <Order params={params} />
    </Suspense>
  );
}

async function Order({ params }: Pick<PageProps<"/orders/[orderId]">, "params">) {
  const { orderId } = await params;
  const trail = await apiOrNull<OrderTrail>(`/recon/orders/${encodeURIComponent(orderId)}`);
  if (!trail) {
    return (
      <EmptyState title={`Nothing in the data mentions ${orderId}`}>
        <Link href="/exceptions" className="text-accent-ink underline underline-offset-2">
          Back to exceptions
        </Link>
      </EmptyState>
    );
  }
  const o = trail.order;
  const back = trail.period ? `/exceptions?period=${trail.period}` : "/exceptions";

  return (
    <>
      <div>
        <Link href={back} className="text-sm text-ink-2 hover:text-ink">
          ← Exceptions
        </Link>
      </div>
      <PageHeader
        title={<span className="font-mono">{trail.orderId}</span>}
        subtitle={
          o
            ? `${METHOD[o.paymentMethod]}${o.gateway ? ` via ${gatewayName(o.gateway)}` : ""} · placed ${dateTime(o.placedAt)} · store says ${sentence(o.financialStatus).toLowerCase()}`
            : "The store has no such order: these records point at it anyway."
        }
      />

      {trail.exceptions.length > 0 ? (
        <Card title={trail.exceptions.length === 1 ? "Exception" : `${trail.exceptions.length} exceptions`}>
          <ul className="flex flex-col gap-3">
            {trail.exceptions.map((e) => (
              <li key={e.id} className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <SeverityLabel severity={e.severity} />
                  <span className="font-medium">{e.title}</span>
                  <span className="figures text-ink-2">{rupees(e.amountPaise)}</span>
                </div>
                <p className="text-sm text-ink-2">{e.explanation}</p>
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <div className="rounded-lg border border-hairline bg-surface px-5 py-3 text-sm">
          <StatusText tone="good">No exceptions for this order</StatusText>
        </div>
      )}

      {o ? (
        <Card title="Store order" aside={<SourceRef source={o.source} />}>
          <dl className="figures grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
            <Field label="Total" value={rupees(o.totalPaise)} />
            <Field label="Subtotal" value={rupees(o.subtotalPaise)} />
            <Field label="Discount" value={rupees(o.discountPaise)} />
            <Field label="Shipping" value={rupees(o.shippingPaise)} />
            <Field label="Payment status" value={sentence(o.financialStatus)} />
            <Field label="Fulfilment" value={sentence(o.fulfillmentStatus)} />
            <Field label="Delivery" value={o.deliveryStatus ? `${sentence(o.deliveryStatus)}${o.deliveredAt ? `, ${day(o.deliveredAt)}` : ""}` : "–"} />
            <Field label="Tags" value={o.tags.length ? o.tags.join(", ") : "–"} />
          </dl>
        </Card>
      ) : null}

      {o?.paymentMethod === "COD" && trail.payments.length === 0 ? null : (
        <Card title="Payment attempts">
          {trail.payments.length === 0 && !trail.webhookEvents.some((e) => e.type.startsWith("payment.")) ? (
            <p className="text-sm text-ink-2">No payment attempts in the gateway exports or webhooks.</p>
          ) : trail.payments.length === 0 ? (
            <p className="text-sm text-ink-2">Not in the gateway exports; see the webhook events below.</p>
          ) : (
            <Table head={["Gateway", "Payment", "Status", right("Amount"), right("Fee + GST"), "When", "Source"]}>
              {trail.payments.map((p) => (
                <tr key={`${p.gateway}:${p.paymentId}`}>
                  <td className={td}>{gatewayName(p.gateway)}</td>
                  <td className={`${td} font-mono text-xs`}>{p.paymentId}</td>
                  <td className={td}>{sentence(p.status)}</td>
                  <td className={tdNum}>{rupees(p.amountPaise)}</td>
                  <td className={tdNum}>{rupees(p.feePaise + p.taxPaise)}</td>
                  <td className={`${td} whitespace-nowrap`}>{dateTime(p.attemptedAt)}</td>
                  <td className={td}>
                    <SourceRef source={p.source} />
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}

      {trail.refunds.length + trail.disputes.length > 0 ? (
        <Card title="Refunds and disputes">
          <Table head={["Kind", "Id", "Payment", "Status", right("Amount"), "When", "Source"]}>
            {trail.refunds.map((r) => (
              <tr key={r.refundId}>
                <td className={td}>Refund</td>
                <td className={`${td} font-mono text-xs`}>{r.refundId}</td>
                <td className={`${td} font-mono text-xs`}>{r.paymentId}</td>
                <td className={td}>{sentence(r.status)}</td>
                <td className={tdNum}>{rupees(r.amountPaise)}</td>
                <td className={`${td} whitespace-nowrap`}>{dateTime(r.createdAt)}</td>
                <td className={td}>
                  <SourceRef source={r.source} />
                </td>
              </tr>
            ))}
            {trail.disputes.map((d) => (
              <tr key={d.disputeId}>
                <td className={td}>Dispute{d.reason ? ` (${d.reason})` : ""}</td>
                <td className={`${td} font-mono text-xs`}>{d.disputeId}</td>
                <td className={`${td} font-mono text-xs`}>{d.paymentId}</td>
                <td className={td}>{sentence(d.status)}</td>
                <td className={tdNum}>{rupees(d.amountPaise)}</td>
                <td className={`${td} whitespace-nowrap`}>{day(d.openedOn)}</td>
                <td className={td}>
                  <SourceRef source={d.source} />
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      ) : null}

      {trail.settlementLines.length > 0 ? (
        <Card title="Payouts">
          <Table head={["Payout", "Line", "For", right("Amount"), right("Fee + GST"), right("Net"), "Settled", "Source"]}>
            {trail.settlementLines.map((l) => (
              <tr key={`${l.settlementId}:${l.type}:${l.entityId}`}>
                <td className={`${td} font-mono text-xs`}>{l.settlementId}</td>
                <td className={td}>{sentence(l.type)}</td>
                <td className={`${td} font-mono text-xs`}>{l.entityId}</td>
                <td className={tdNum}>{rupees(l.amountPaise)}</td>
                <td className={tdNum}>{rupees(l.feePaise + l.taxPaise)}</td>
                <td className={tdNum}>{rupees(l.amountPaise - l.feePaise - l.taxPaise)}</td>
                <td className={`${td} whitespace-nowrap`}>{day(l.settledOn)}</td>
                <td className={td}>
                  <SourceRef source={l.source} />
                </td>
              </tr>
            ))}
          </Table>
          <ul className="mt-7 flex flex-col gap-1 text-sm text-ink-2">
            {trail.payouts.map((b) => {
              const credit = trail.bankLines.find((line) => line.reference === b.utr);
              return (
                <li key={`${b.settlementId}:${b.utr}`}>
                  {gatewayName(b.gateway)} payout <span className="font-mono text-xs">{b.settlementId}</span> carried {b.lines} lines, net{" "}
                  <span className="figures">{rupees(b.netPaise)}</span>, by UTR <span className="font-mono text-xs">{b.utr}</span>:{" "}
                  {credit ? (
                    <>
                      bank credited <span className="figures">{rupees(credit.creditPaise)}</span> on {day(credit.postedOn)}{" "}
                      {credit.creditPaise === b.netPaise ? (
                        <StatusText tone="good">matches</StatusText>
                      ) : (
                        <StatusText tone="critical">{rupees(Math.abs(credit.creditPaise - b.netPaise))} different</StatusText>
                      )}
                    </>
                  ) : (
                    <StatusText tone="critical">no bank credit with this UTR</StatusText>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}

      {trail.codRemittances.length > 0 ? (
        <Card title="COD remittance">
          <Table head={["AWB", "Courier", right("Collected"), right("Remitted"), "Remittance", "Remitted on", "Source"]}>
            {trail.codRemittances.map((c) => (
              <tr key={c.awb}>
                <td className={`${td} font-mono text-xs`}>{c.awb}</td>
                <td className={td}>{c.courier}</td>
                <td className={tdNum}>{rupees(c.collectedPaise)}</td>
                <td className={tdNum}>{rupees(c.remittedPaise)}</td>
                <td className={`${td} font-mono text-xs`}>{c.remittanceRef}</td>
                <td className={`${td} whitespace-nowrap`}>{day(c.remittedOn)}</td>
                <td className={td}>
                  <SourceRef source={c.source} />
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      ) : null}

      {trail.bankLines.length > 0 ? (
        <Card title="Bank credits" aside="Each credit covers the whole payout or remittance batch">
          <Table head={["Posted", "Narration", right("Credit"), "Source"]}>
            {trail.bankLines.map((b) => (
              <tr key={`${b.source.file}:${b.source.line}`}>
                <td className={`${td} whitespace-nowrap`}>{day(b.postedOn)}</td>
                <td className={`${td} font-mono text-xs break-all`}>{b.narration}</td>
                <td className={tdNum}>{rupees(b.creditPaise)}</td>
                <td className={td}>
                  <SourceRef source={b.source} />
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      ) : null}

      {trail.webhookEvents.length > 0 ? (
        <Card title="Webhook events">
          <Table head={["Event", "Type", "For", right("Amount"), "Happened", right("Deliveries")]}>
            {trail.webhookEvents.map((e) => (
              <tr key={e.eventId}>
                <td className={`${td} font-mono text-xs`}>{e.eventId}</td>
                <td className={td}>{e.type}</td>
                <td className={`${td} font-mono text-xs`}>{e.refundId ?? e.paymentId ?? "–"}</td>
                <td className={tdNum}>{e.amountPaise === null ? "–" : rupees(e.amountPaise)}</td>
                <td className={`${td} whitespace-nowrap`}>{dateTime(e.occurredAt)}</td>
                <td className={tdNum}>{e.deliveries}</td>
              </tr>
            ))}
          </Table>
        </Card>
      ) : null}
    </>
  );
}

const METHOD = { PREPAID: "Prepaid", COD: "Cash on delivery", NONE: "No payment due" } as const;

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-ink-2">{label}</dt>
      <dd className="mt-0.5">{value}</dd>
    </div>
  );
}
