import { lakhTick, pct, rupees } from "@/lib/format";
import type { Waterfall } from "@/lib/types";

type Tone = "ink" | "muted" | "faint" | "negative" | "hue";

interface Step {
  label: string;
  note: string;
  sign: "+" | "−" | "";
  paise: number;
  /** Where the bar starts and ends on the scale, in paise. */
  from: number;
  to: number;
  tone: Tone;
}

const FILL: Record<Tone, string> = {
  ink: "bg-chart-ink",
  muted: "bg-chart-muted",
  faint: "bg-chart-faint",
  negative: "bg-negative",
  hue: "bg-hue",
};

/**
 * Round tick step for a scale running to `max` (rupees), aiming at about six
 * ticks, with the top tick above the largest bar so no bar touches the edge.
 */
function scale(maxRupees: number) {
  const raw = maxRupees / 6;
  const magnitude = 10 ** Math.floor(Math.log10(raw || 1));
  const residual = raw / magnitude;
  const step = (residual > 5 ? 10 : residual > 2.5 ? 5 : residual > 2 ? 2.5 : residual > 1 ? 2 : 1) * magnitude;
  let top = Math.ceil(maxRupees / step) * step;
  if (top <= maxRupees) top += step;
  const ticks: number[] = [];
  for (let t = 0; t <= top + step / 2; t += step) ticks.push(t);
  return { top, ticks };
}

/**
 * The month's money as a bridge: what should have come in at the top, each
 * deduction floating where it comes off the running total, and what reached
 * the bank at the bottom. Only the received bar carries the data hue; overdue
 * money is the one state colour; money still on its way is a pale grey because
 * it is expected, not lost.
 */
export function MoneyBridge({ waterfall: w }: { waterfall: Waterfall }) {
  const steps: Step[] = [];
  let run = w.expectedPaise;
  steps.push({
    label: "Expected",
    note: "Prepaid marked paid, and delivered COD",
    sign: "",
    paise: w.expectedPaise,
    from: 0,
    to: run,
    tone: "ink",
  });
  steps.push({
    label: "Extra collected",
    note: "Duplicates, overcharges, unknown orders",
    sign: "+",
    paise: w.extraCollectedPaise,
    from: run,
    to: run + w.extraCollectedPaise,
    tone: "muted",
  });
  run += w.extraCollectedPaise;
  const deductions: Array<Pick<Step, "label" | "note" | "paise" | "tone">> = [
    { label: "Never collected", note: "Marked paid, but the payment failed", paise: w.notCollectedPaise, tone: "muted" },
    { label: "Fees and GST", note: "Kept by Razorpay and Cashfree", paise: w.feesPaise, tone: "muted" },
    { label: "Refunds", note: "Taken back out of payouts", paise: w.refundsPaise, tone: "muted" },
    { label: "Chargebacks", note: "Disputes lost, out of payouts", paise: w.chargebacksPaise, tone: "muted" },
    { label: "Overdue", note: "Unpaid, missing from the bank, or short", paise: w.stuckPaise, tone: "negative" },
    { label: "Still on its way", note: "Inside its payout or remittance window", paise: w.inTransitPaise, tone: "faint" },
  ];
  for (const d of deductions) {
    steps.push({ ...d, sign: "−", from: run - d.paise, to: run });
    run -= d.paise;
  }
  steps.push({ label: "Received", note: "Credited in the bank statement", sign: "", paise: w.receivedPaise, from: 0, to: w.receivedPaise, tone: "hue" });

  // The steps are the parts of one sum: they must land exactly on what was received.
  const gap = run - w.receivedPaise;
  const { top, ticks } = scale((w.expectedPaise + w.extraCollectedPaise) / 100);
  const at = (paise: number) => `${(paise / 100 / top) * 100}%`;

  return (
    <figure className="m-0">
      <div className="relative">
        {/* Gridlines, on the plot column only. */}
        <div aria-hidden className="pointer-events-none absolute inset-0 hidden sm:grid sm:grid-cols-[232px_minmax(0,1fr)_120px] sm:gap-x-5">
          <span />
          <span className="relative">
            {ticks.map((t) => (
              <span key={t} className="absolute top-0 bottom-0 w-px bg-grid" style={{ left: at(t * 100) }} />
            ))}
          </span>
        </div>

        <ol className="relative flex flex-col" aria-label="From expected to received, step by step">
          {steps.map((s) => (
            <li
              key={s.label}
              className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-1.5 py-2 sm:grid-cols-[232px_minmax(0,1fr)_120px] ${s.label === "Received" ? "mt-1 border-t border-border pt-3" : ""}`}
            >
              <div className="min-w-0">
                <p className={`leading-5 ${s.sign === "" ? "font-medium" : ""}`}>{s.label}</p>
                <p className="truncate text-xs leading-4 text-muted">
                  {s.note}
                </p>
              </div>
              <div className="relative col-span-2 row-start-2 h-3 sm:col-span-1 sm:row-start-auto" >
                {s.paise > 0 ? (
                  <span
                    className={`absolute top-0 h-3 ${FILL[s.tone]}`}
                    style={{ left: at(s.from), width: `max(${at(s.to - s.from)}, 2px)` }}
                  />
                ) : null}
              </div>
              <div className="figures col-start-2 row-start-1 text-right whitespace-nowrap sm:col-start-auto sm:row-start-auto">
                <p className={`leading-5 ${s.sign === "" ? "font-bold" : ""} ${s.tone === "negative" && s.paise > 0 ? "text-negative" : ""} ${s.paise === 0 ? "text-muted" : ""}`}>
                  {s.sign ? <span className="mr-1 font-normal text-muted">{s.sign}</span> : null}
                  {rupees(s.paise)}
                </p>
                {/* The bars of small steps are slivers on this scale; the share says what they can't. */}
                <p className="text-xs leading-4 text-muted">{s.label === "Expected" ? "100%" : pct(s.paise, w.expectedPaise)}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>

      {/* The scale: round steps in lakhs, the top one above the largest bar. */}
      <div aria-hidden className="mt-2 grid grid-cols-1 text-xs text-muted sm:grid-cols-[232px_minmax(0,1fr)_120px] sm:gap-x-5">
        <span className="hidden sm:block" />
        <span className="figures relative h-4">
          {ticks.map((t, i) => (
            <span
              key={t}
              className="absolute top-0 whitespace-nowrap"
              style={{ left: at(t * 100), transform: i === 0 ? "none" : "translateX(-50%)" }}
            >
              {lakhTick(t)}
            </span>
          ))}
        </span>
      </div>

      {gap !== 0 ? (
        <figcaption className="mt-3 rounded-md border border-notice-border bg-notice-bg px-3 py-2 text-xs text-notice-ink">
          The steps miss what was received by {rupees(Math.abs(gap))}.
        </figcaption>
      ) : null}
    </figure>
  );
}
