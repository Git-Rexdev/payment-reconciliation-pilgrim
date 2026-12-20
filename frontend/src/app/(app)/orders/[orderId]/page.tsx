import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { AlertIcon, ArrowLeftIcon, CheckIcon, ClockIcon } from "@/components/icons";
import { Dash, Id, num as numCol, PageHeader, Panel, PanelSkeleton, SeverityLabel, Skeleton, SourceRef, StatusText, Table } from "@/components/ui";
import { apiOrNull } from "@/lib/api";
import { dateTime, day, gatewayName, rupees, sentence } from "@/lib/format";
import { nextStep } from "@/lib/issues";
import type { OrderTrail, ReconException, Source } from "@/lib/types";

// One order: "where did this order's money get to, and what went wrong?" The
// trail strip follows it stage by stage to the bank; every record under it
// names the file and line it came from.

export async function generateMetadata({ params }: PageProps<"/orders/[orderId]">): Promise<Metadata> {
  const { orderId } = await params;
  return { title: `${orderId} · Payment reconciliation` };
}

export default function OrderPage({ params }: PageProps<"/orders/[orderId]">) {
  return (
    <Suspense fallback={<OrderSkeleton />}>
      <Order params={params} />
    </Suspense>
  );
}

const METHOD = { PREPAID: "Prepaid", COD: "Cash on delivery", NONE: "Nothing to pay" } as const;

async function Order({ params }: Pick<PageProps<"/orders/[orderId]">, "params">) {
  const { orderId } = await params;
  const trail = await apiOrNull<OrderTrail>(`/recon/orders/${encodeURIComponent(orderId)}`);
  if (!trail) {
    return (
      <>
        <PageHeader back={<BackLink href="/exceptions" />} title={<span className="font-mono">{orderId}</span>} subtitle="Nothing in the loaded files mentions this id." />
        <Panel>
          <p>
            Check the id, or search the{" "}
            <Link href={`/exceptions?q=${encodeURIComponent(orderId)}`} className="link underline">
              exceptions
            </Link>{" "}
            for a payment, payout or AWB.
          </p>
        </Panel>
      </>
    );
  }
  const o = trail.order;
  const back = trail.period ? `/exceptions?period=${trail.period}` : "/exceptions";
  const exceptions = [...trail.exceptions, ...(await batchExceptions(trail))];

  return (
    <>
      <PageHeader
        back={<BackLink href={back} />}
        title={<span className="font-mono">{trail.orderId}</span>}
        subtitle={
          o ? (
            <>
              {METHOD[o.paymentMethod]}
              {o.gateway ? ` via ${gatewayName(o.gateway)}` : ""} · <span className="figures">{rupees(o.totalPaise)}</span> · placed {dateTime(o.placedAt)}. The
              store says {sentence(o.financialStatus).toLowerCase()}.
            </>
          ) : (
            "The store has no such order, but these records point at it."
          )
        }
      />

      <Findings exceptions={exceptions} orderId={trail.orderId} />
      <Journey trail={trail} exceptions={exceptions} />

      {o ? (
        <Panel title="Store order" aside={<SourceRef source={o.source} />}>
          <dl className="figures grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            <Field label="Total" value={rupees(o.totalPaise)} strong />
            <Field label="Subtotal" value={rupees(o.subtotalPaise)} />
            <Field label="Discount" value={o.discountPaise ? `−${rupees(o.discountPaise)}` : rupees(0)} />
            <Field label="Shipping" value={rupees(o.shippingPaise)} />
            <Field label="Payment status" value={sentence(o.financialStatus)} />
            <Field label="Fulfilment" value={sentence(o.fulfillmentStatus)} />
            <Field label="Delivery" value={o.deliveryStatus ? `${sentence(o.deliveryStatus)}${o.deliveredAt ? `, ${day(o.deliveredAt)}` : ""}` : "–"} />
            <Field label="Tags" value={o.tags.length ? o.tags.join(", ") : "–"} />
          </dl>
        </Panel>
      ) : null}

      <Evidence trail={trail} exceptions={exceptions} />
    </>
  );
}

function BackLink({ href }: { href: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 text-sm font-medium text-muted transition-colors hover:text-ink">
      <ArrowLeftIcon size={14} />
      Exceptions
    </Link>
  );
}

/**
 * Exceptions raised on the payout or COD remittance batch that carried this
 * order's money (a payout missing from the bank names the payout, not each of
 * its orders). The order's own trail doesn't list them, so ask for them by the
 * batch's reference; the engine's verdict then drives the stage and the finding.
 */
async function batchExceptions(trail: OrderTrail): Promise<ReconException[]> {
  const refs = [...new Set([...trail.payouts.map((p) => p.settlementId), ...trail.codRemittances.map((c) => c.remittanceRef)])];
  if (!trail.period || refs.length === 0) return [];
  const found = await Promise.all(
    refs.map((ref) => apiOrNull<ReconException[]>(`/recon/exceptions?period=${trail.period}&q=${encodeURIComponent(ref)}`)),
  );
  const own = new Set(trail.exceptions.map((e) => e.id));
  const byId = new Map<string, ReconException>();
  for (const e of found.flat()) if (e && !e.orderId && e.reference && refs.includes(e.reference) && !own.has(e.id)) byId.set(e.id, e);
  return [...byId.values()];
}

/** What is wrong with this order, read first, with what to do about it. */
function Findings({ exceptions, orderId }: { exceptions: ReconException[]; orderId: string }) {
  if (exceptions.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-surface px-5 py-4">
        <StatusText tone="good">No exceptions: this order&rsquo;s money is accounted for.</StatusText>
      </div>
    );
  }
  return (
    <section aria-label="Exceptions" className="rounded-lg border border-border bg-surface">
      {exceptions.map((e) => {
        const step = nextStep(e.type);
        const onBatch = e.orderId !== orderId;
        return (
          <article key={e.id} className="grid gap-x-8 gap-y-2 border-t border-rule px-5 py-4 first:border-t-0 md:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <SeverityLabel severity={e.severity} />
                <h2 className="text-base font-medium">{e.title}</h2>
                {onBatch ? <span className="text-[13px] text-muted">on the batch that carried this order</span> : null}
              </div>
              <p className="mt-1.5 max-w-[80ch]">{e.explanation}</p>
              {step ? <p className="mt-1.5 text-muted">Next step: {step.charAt(0).toLowerCase() + step.slice(1)}.</p> : null}
            </div>
            <p className="figures text-[22px] leading-7 font-bold md:text-right">{rupees(e.amountPaise)}</p>
          </article>
        );
      })}
    </section>
  );
}

type StageState = "done" | "missing" | "waiting" | "skipped";
interface Stage {
  label: string;
  state: StageState;
  headline: ReactNode;
  detail?: ReactNode;
  source?: Source;
}

/**
 * The stages an order's money passes through on its way to the bank. A stage
 * is missing when an exception says so, waiting when it simply hasn't happened
 * yet (still inside its window), and skipped when it doesn't apply.
 */
function stagesFor(trail: OrderTrail, exceptions: ReconException[]): Stage[] {
  const o = trail.order;
  const types = new Set(exceptions.map((e) => e.type));
  const flagged = (...t: string[]) => t.some((x) => types.has(x));

  const placed: Stage = o
    ? { label: "Placed", state: "done", headline: day(o.placedAt), detail: <span className="figures">{rupees(o.totalPaise)}</span>, source: o.source }
    : { label: "Placed", state: "missing", headline: "Not in the store", detail: "No order with this id" };

  if (o?.paymentMethod === "NONE") {
    return [placed, { label: "Payment", state: "skipped", headline: "Nothing to pay", detail: "A zero-value order" }];
  }

  if (o?.paymentMethod === "COD") {
    const delivered = o.deliveryStatus?.toLowerCase() === "delivered";
    const remit = trail.codRemittances[0];
    const credit = remit ? trail.bankLines.find((b) => b.reference === remit.remittanceRef) : undefined;
    const short = remit ? remit.collectedPaise - remit.remittedPaise : 0;
    return [
      placed,
      delivered
        ? { label: "Delivered", state: "done", headline: day(o.deliveredAt), detail: "Cash collected by the courier" }
        : { label: "Delivered", state: o.deliveryStatus ? "skipped" : "waiting", headline: o.deliveryStatus ? sentence(o.deliveryStatus) : "Not yet" },
      remit
        ? {
            label: "Remitted by courier",
            state: short > 0 ? "missing" : "done",
            headline: day(remit.remittedOn),
            detail: (
              <>
                <span className="figures">{rupees(remit.remittedPaise)}</span> by {remit.courier}
                {short > 0 ? <span className="text-negative">, {rupees(short)} short</span> : null}
              </>
            ),
            source: remit.source,
          }
        : {
            label: "Remitted by courier",
            state: flagged("COD_REMITTANCE_OVERDUE") ? "missing" : delivered ? "waiting" : "skipped",
            headline: flagged("COD_REMITTANCE_OVERDUE") ? "Overdue" : delivered ? "Not yet" : "Nothing to remit",
            detail: flagged("COD_REMITTANCE_OVERDUE") ? "Past the 10-day remittance window" : delivered ? "Inside the remittance window" : undefined,
          },
      credit
        ? { label: "In the bank", state: "done", headline: day(credit.postedOn), detail: <>In a <span className="figures">{rupees(credit.creditPaise)}</span> batch credit</>, source: credit.source }
        : {
            label: "In the bank",
            state: flagged("COD_REMITTANCE_NOT_IN_BANK", "COD_BANK_MISMATCH") ? "missing" : remit ? "waiting" : "skipped",
            headline: flagged("COD_REMITTANCE_NOT_IN_BANK") ? "Missing" : remit ? "Not yet" : "–",
          },
    ];
  }

  // Prepaid (or a payment for an order the store doesn't have).
  const captured = trail.payments.filter((p) => p.status === "CAPTURED");
  const failed = trail.payments.filter((p) => p.status === "FAILED");
  const fromWebhook = trail.webhookEvents.find((e) => e.type === "payment.captured");
  const paidLines = trail.settlementLines.filter((l) => l.type.toUpperCase() === "PAYMENT");
  const payout = trail.payouts[0];
  const credit = payout ? trail.bankLines.find((b) => b.reference === payout.utr) : undefined;
  const capturedPaise = captured.reduce((s, p) => s + p.amountPaise, 0);
  const netPaise = paidLines.reduce((s, l) => s + l.amountPaise - l.feePaise - l.taxPaise, 0);

  const charged: Stage =
    captured.length > 0
      ? {
          label: "Charged",
          state: captured.length > 1 ? "missing" : "done",
          headline: day(captured[0].attemptedAt),
          detail: (
            <>
              <span className="figures">{rupees(capturedPaise)}</span> on {gatewayName(captured[0].gateway)}
              {captured.length > 1 ? <span className="text-negative">, {captured.length} charges</span> : null}
            </>
          ),
          source: captured[0].source,
        }
      : fromWebhook
        ? { label: "Charged", state: "done", headline: day(fromWebhook.occurredAt), detail: "Known from a webhook only" }
        : {
            label: "Charged",
            state: failed.length > 0 || flagged("ORDER_PAID_PAYMENT_FAILED") ? "missing" : "waiting",
            headline: failed.length > 0 ? "Payment failed" : "No payment",
            detail: failed.length > 0 ? `${failed.length} failed ${failed.length === 1 ? "attempt" : "attempts"}` : undefined,
            source: failed[0]?.source,
          };

  const paidOut: Stage =
    paidLines.length > 0
      ? {
          label: "Paid out",
          state: "done",
          headline: day(paidLines[0].settledOn),
          detail: (
            <>
              <span className="figures">{rupees(netPaise)}</span> after fees
            </>
          ),
          source: paidLines[0].source,
        }
      : {
          label: "Paid out",
          state: flagged("CAPTURED_NOT_SETTLED") ? "missing" : charged.state === "done" ? "waiting" : "skipped",
          headline: flagged("CAPTURED_NOT_SETTLED") ? "Never paid out" : charged.state === "done" ? "Not yet" : "–",
          detail: flagged("CAPTURED_NOT_SETTLED") ? "Past the gateway's payout window" : charged.state === "done" ? "Inside the payout window" : undefined,
        };

  const inBank: Stage = credit
    ? {
        label: "In the bank",
        state: credit.creditPaise === payout.netPaise ? "done" : "missing",
        headline: day(credit.postedOn),
        detail: (
          <>
            In a <span className="figures">{rupees(credit.creditPaise)}</span> payout of {payout.lines} lines
          </>
        ),
        source: credit.source,
      }
    : {
        label: "In the bank",
        state: payout ? (flagged("SETTLEMENT_NOT_IN_BANK") ? "missing" : "waiting") : "skipped",
        headline: payout ? (flagged("SETTLEMENT_NOT_IN_BANK") ? "Payout never arrived" : "Not yet") : "–",
        detail: payout ? (
          <>
            No credit with UTR <span className="font-mono text-xs">{payout.utr}</span>
          </>
        ) : undefined,
      };

  return [placed, charged, paidOut, inBank];
}

const STATE: Record<StageState, { Icon: typeof CheckIcon; mark: string; word: string }> = {
  done: { Icon: CheckIcon, mark: "bg-ink text-surface", word: "Done" },
  missing: { Icon: AlertIcon, mark: "bg-negative text-white", word: "Problem" },
  waiting: { Icon: ClockIcon, mark: "bg-surface text-muted ring-1 ring-control ring-inset", word: "Waiting" },
  skipped: { Icon: ClockIcon, mark: "bg-surface text-faint ring-1 ring-rule ring-inset", word: "Doesn't apply" },
};

/** The order's trail to the bank: one cell per stage, joined by a line, the problem stage in red. */
function Journey({ trail, exceptions }: { trail: OrderTrail; exceptions: ReconException[] }) {
  const stages = stagesFor(trail, exceptions);
  return (
    <Panel id="journey" title="Its money, stage by stage">
      <ol className={`grid gap-y-5 sm:gap-x-4 ${stages.length === 4 ? "sm:grid-cols-4" : "sm:grid-cols-2"}`}>
        {stages.map((s, i) => {
          const { Icon, mark, word } = STATE[s.state];
          return (
            <li key={s.label} className="relative min-w-0 pl-10 sm:pt-10 sm:pl-0">
              {/* The connecting line, from this stage's mark to the next one's. */}
              {i < stages.length - 1 ? (
                <span
                  aria-hidden
                  className={`absolute top-7 bottom-[-20px] left-[11px] w-0.5 sm:top-[11px] sm:right-[-16px] sm:bottom-auto sm:left-7 sm:h-0.5 sm:w-auto ${s.state === "done" ? "bg-ink" : "bg-rule"}`}
                />
              ) : null}
              <span className={`absolute top-0 left-0 flex size-6 items-center justify-center rounded-full ${mark}`}>
                <Icon size={14} />
                <span className="sr-only">{word}: </span>
              </span>
              <p className="text-[13px] text-muted">{s.label}</p>
              <p className={`mt-0.5 font-medium ${s.state === "missing" ? "text-negative" : s.state === "done" ? "" : "text-muted"}`}>{s.headline}</p>
              {s.detail ? <p className="mt-0.5 text-[13px] text-muted">{s.detail}</p> : null}
              {s.source ? (
                <p className="mt-1">
                  <SourceRef source={s.source} />
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

/** Every record about the order, each with its file and line. Sections without records are left out. */
function Evidence({ trail, exceptions }: { trail: OrderTrail; exceptions: ReconException[] }) {
  const o = trail.order;
  const missingPayouts = new Set(exceptions.filter((e) => e.type === "SETTLEMENT_NOT_IN_BANK").map((e) => e.reference));
  return (
    <>
      {o?.paymentMethod === "COD" && trail.payments.length === 0 ? null : (
        <Panel title="Payment attempts" flush>
          {trail.payments.length === 0 ? (
            <p className="px-5 pb-3 text-muted">
              {trail.webhookEvents.some((e) => e.type.startsWith("payment."))
                ? "Not in the gateway exports; the webhook events below have it."
                : "No payment attempts in the gateway exports or webhooks."}
            </p>
          ) : (
            <Table stack head={["Gateway", "Payment", "Status", numCol("Amount"), numCol("Fee + GST"), "When", "Source"]} minWidth={860}>
              {trail.payments.map((p) => (
                <tr key={`${p.gateway}:${p.paymentId}`}>
                  <td data-label="Gateway">{gatewayName(p.gateway)}</td>
                  <td data-label="Payment">
                    <Id>{p.paymentId}</Id>
                    {p.method ? <span className="ml-2 text-xs text-muted">{p.method.toUpperCase() === p.method ? p.method : sentence(p.method)}</span> : null}
                  </td>
                  <td data-label="Status">{p.status === "FAILED" ? <span className="text-negative">Failed</span> : "Captured"}</td>
                  <td data-label="Amount" className="num">{rupees(p.amountPaise)}</td>
                  <td data-label="Fee + GST" className="num text-muted">{rupees(p.feePaise + p.taxPaise)}</td>
                  <td data-label="When" className="whitespace-nowrap">{dateTime(p.attemptedAt)}</td>
                  <td data-label="Source" className="wide">
                    <SourceRef source={p.source} />
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Panel>
      )}

      {trail.refunds.length + trail.disputes.length > 0 ? (
        <Panel title="Refunds and disputes" flush>
          <Table stack head={["Kind", "Id", "Payment", "Status", numCol("Amount"), "When", "Source"]} minWidth={860}>
            {trail.refunds.map((r) => (
              <tr key={r.refundId}>
                <td data-label="Kind">Refund</td>
                <td data-label="Id">
                  <Id>{r.refundId}</Id>
                </td>
                <td data-label="Payment">
                  <Id className="text-muted">{r.paymentId}</Id>
                </td>
                <td data-label="Status" className={r.status.toUpperCase() === "FAILED" ? "text-negative" : ""}>{sentence(r.status)}</td>
                <td data-label="Amount" className="num">{rupees(r.amountPaise)}</td>
                <td data-label="When" className="whitespace-nowrap">{dateTime(r.createdAt)}</td>
                <td data-label="Source" className="wide">
                  <SourceRef source={r.source} />
                </td>
              </tr>
            ))}
            {trail.disputes.map((d) => (
              <tr key={d.disputeId}>
                <td data-label="Kind">Dispute{d.reason ? <span className="text-muted"> ({d.reason})</span> : null}</td>
                <td data-label="Id">
                  <Id>{d.disputeId}</Id>
                </td>
                <td data-label="Payment">
                  <Id className="text-muted">{d.paymentId}</Id>
                </td>
                <td data-label="Status">{sentence(d.status)}</td>
                <td data-label="Amount" className="num">{rupees(d.amountPaise)}</td>
                <td data-label="When" className="whitespace-nowrap">{day(d.openedOn)}</td>
                <td data-label="Source" className="wide">
                  <SourceRef source={d.source} />
                </td>
              </tr>
            ))}
          </Table>
        </Panel>
      ) : null}

      {trail.settlementLines.length > 0 ? (
        <Panel title="Payouts" flush>
          <Table stack head={["Payout", "Line", "For", numCol("Amount"), numCol("Fee + GST"), numCol("Net"), "Settled", "Source"]} minWidth={920}>
            {trail.settlementLines.map((l) => (
              <tr key={`${l.settlementId}:${l.type}:${l.entityId}`}>
                <td data-label="Payout">
                  <Id>{l.settlementId}</Id>
                </td>
                <td data-label="Line">{sentence(l.type)}</td>
                <td data-label="For">
                  <Id className="text-muted">{l.entityId}</Id>
                </td>
                <td data-label="Amount" className="num">{rupees(l.amountPaise)}</td>
                <td data-label="Fee + GST" className="num text-muted">{rupees(l.feePaise + l.taxPaise)}</td>
                <td data-label="Net" className="num font-medium">{rupees(l.amountPaise - l.feePaise - l.taxPaise)}</td>
                <td data-label="Settled" className="whitespace-nowrap">{day(l.settledOn)}</td>
                <td data-label="Source" className="wide">
                  <SourceRef source={l.source} />
                </td>
              </tr>
            ))}
          </Table>
          <ul className="mx-5 mt-2 mb-3 flex flex-col gap-1.5 border-t border-border pt-3">
            {trail.payouts.map((b) => {
              const credit = trail.bankLines.find((line) => line.reference === b.utr);
              return (
                <li key={`${b.settlementId}:${b.utr}`} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>
                    {gatewayName(b.gateway)} payout <Id>{b.settlementId}</Id> carried {b.lines} lines, net{" "}
                    <span className="figures">{rupees(b.netPaise)}</span>, under UTR <Id>{b.utr}</Id>.
                  </span>
                  {credit ? (
                    credit.creditPaise === b.netPaise ? (
                      <StatusText tone="good">Bank credited it in full on {day(credit.postedOn)}</StatusText>
                    ) : (
                      <StatusText tone="bad">Bank credit differs by {rupees(Math.abs(credit.creditPaise - b.netPaise))}</StatusText>
                    )
                  ) : missingPayouts.has(b.settlementId) ? (
                    <StatusText tone="bad">No bank credit with this UTR</StatusText>
                  ) : (
                    <StatusText tone="waiting">No bank credit yet</StatusText>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>
      ) : null}

      {trail.codRemittances.length > 0 ? (
        <Panel title="COD remittance" flush>
          <Table stack head={["AWB", "Courier", numCol("Collected"), numCol("Remitted"), "Remittance", "Remitted on", "Source"]} minWidth={860}>
            {trail.codRemittances.map((c) => (
              <tr key={c.awb}>
                <td data-label="AWB">
                  <Id>{c.awb}</Id>
                </td>
                <td data-label="Courier">{c.courier}</td>
                <td data-label="Collected" className="num">{rupees(c.collectedPaise)}</td>
                <td data-label="Remitted" className={`num ${c.remittedPaise < c.collectedPaise ? "text-negative" : ""}`}>{rupees(c.remittedPaise)}</td>
                <td data-label="Remittance">
                  <Id className="text-muted">{c.remittanceRef}</Id>
                </td>
                <td data-label="Remitted on" className="whitespace-nowrap">{day(c.remittedOn)}</td>
                <td data-label="Source" className="wide">
                  <SourceRef source={c.source} />
                </td>
              </tr>
            ))}
          </Table>
        </Panel>
      ) : null}

      {trail.bankLines.length > 0 ? (
        <Panel title="Bank credits" aside="Each credit covers the whole payout or remittance batch" flush>
          <Table stack head={["Posted", "Narration", numCol("Credit"), "Source"]} minWidth={720}>
            {trail.bankLines.map((b) => (
              <tr key={`${b.source.file}:${b.source.line}`}>
                <td data-label="Posted" className="whitespace-nowrap">{day(b.postedOn)}</td>
                <td data-label="Narration" className="wide">
                  <Id className="break-all">{b.narration}</Id>
                </td>
                <td data-label="Credit" className="num">{rupees(b.creditPaise)}</td>
                <td data-label="Source" className="wide">
                  <SourceRef source={b.source} />
                </td>
              </tr>
            ))}
          </Table>
        </Panel>
      ) : null}

      {trail.webhookEvents.length > 0 ? (
        <Panel title="Webhook events" flush>
          <Table stack head={["Event", "Type", "For", numCol("Amount"), "Happened", numCol("Deliveries")]} minWidth={820}>
            {trail.webhookEvents.map((e) => (
              <tr key={e.eventId}>
                <td data-label="Event">
                  <Id>{e.eventId}</Id>
                </td>
                <td data-label="Type">
                  {e.type}
                  {e.error ? <p className="text-xs text-negative">{e.error}</p> : null}
                </td>
                <td data-label="For">{e.refundId ?? e.paymentId ? <Id className="text-muted">{e.refundId ?? e.paymentId}</Id> : <Dash />}</td>
                <td data-label="Amount" className="num">{e.amountPaise === null ? <Dash /> : rupees(e.amountPaise)}</td>
                <td data-label="Happened" className="whitespace-nowrap">{dateTime(e.occurredAt)}</td>
                <td data-label="Deliveries" className={`num ${e.deliveries > 1 ? "" : "text-muted"}`}>{e.deliveries}</td>
              </tr>
            ))}
          </Table>
        </Panel>
      ) : null}
    </>
  );
}

function Field({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className={`mt-0.5 ${strong ? "font-bold" : ""}`}>{value}</dd>
    </div>
  );
}

function OrderSkeleton() {
  return (
    <>
      <div className="mb-3 flex flex-col gap-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="mt-2 h-8 w-40" />
        <Skeleton className="h-5 w-[min(520px,90%)]" />
      </div>
      <PanelSkeleton rows={2} />
      <PanelSkeleton title="Its money, stage by stage" rows={2} />
      <PanelSkeleton title="Store order" rows={2} />
    </>
  );
}
