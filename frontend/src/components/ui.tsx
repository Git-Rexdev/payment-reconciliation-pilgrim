import Link from "next/link";
import type { ReactNode } from "react";
import type { Severity } from "@/lib/types";
import { AlertIcon, CheckIcon, ClockIcon } from "./icons";

/** A white card on the ground: an optional header row (title left, aside right), then its content. */
export function Panel({
  title,
  aside,
  children,
  className = "",
  flush = false,
  id,
}: {
  title?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Content runs to the card's edges (tables bring their own padding). */
  flush?: boolean;
  id?: string;
}) {
  return (
    <section id={id} aria-labelledby={title && id ? `${id}-title` : undefined} className={`min-w-0 rounded-lg border border-border bg-surface ${className}`}>
      {title || aside ? (
        <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 pt-4 pb-3">
          {title ? (
            <h2 id={id ? `${id}-title` : undefined} className="text-base font-medium">
              {title}
            </h2>
          ) : (
            <span />
          )}
          {aside ? <div className="text-sm text-muted">{aside}</div> : null}
        </header>
      ) : null}
      <div className={flush ? "pb-2" : `px-5 pb-5 ${title || aside ? "" : "pt-5"}`}>{children}</div>
    </section>
  );
}

/** The title row: the screen's noun as the h1, one grey line about the data, actions on the right. */
export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div className="min-w-0 max-w-[760px]">
        {back ? <div className="mb-3">{back}</div> : null}
        <h1 className="text-2xl leading-8 font-medium tracking-[-0.01em]">{title}</h1>
        {subtitle ? <p className="mt-1.5 text-[15px] leading-[22px] text-muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
    </div>
  );
}

/** One cell of a divided KPI strip: a grey label above a figure, then an optional note. */
export function Kpi({ label, value, note, tone }: { label: ReactNode; value: ReactNode; note?: ReactNode; tone?: "negative" | "muted" }) {
  const color = tone === "negative" ? "text-negative" : tone === "muted" ? "text-muted" : "";
  return (
    <div className="kpi">
      <p className="text-[13px] text-muted">{label}</p>
      <p className={`figures mt-1 text-[22px] leading-7 font-medium ${color}`}>{value}</p>
      {note ? <p className="mt-0.5 text-xs text-muted">{note}</p> : null}
    </div>
  );
}

export function KpiStrip({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <section aria-label={label} className="kpis">
      {children}
    </section>
  );
}

const SEVERITY: Record<Severity, { label: string; dot: string }> = {
  high: { label: "High", dot: "bg-negative" },
  medium: { label: "Medium", dot: "bg-caution" },
  low: { label: "Low", dot: "bg-chart-muted" },
};

/** Colour never stands alone: a dot and the word. */
export function SeverityLabel({ severity }: { severity: Severity }) {
  const { label, dot } = SEVERITY[severity];
  return (
    <span className="inline-flex flex-none items-center gap-2 whitespace-nowrap">
      <span aria-hidden className={`inline-block size-2 rounded-full ${dot}`} />
      {label}
    </span>
  );
}

/** A state in words with a drawn mark: good (a check), bad (an alert) or waiting (a clock). */
export function StatusText({ tone, children, className = "" }: { tone: "good" | "bad" | "waiting"; children: ReactNode; className?: string }) {
  const styles = {
    good: { color: "text-positive", Icon: CheckIcon },
    bad: { color: "text-negative", Icon: AlertIcon },
    waiting: { color: "text-muted", Icon: ClockIcon },
  }[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 font-medium ${styles.color} ${className}`}>
      <styles.Icon size={14} className="flex-none" />
      <span>{children}</span>
    </span>
  );
}

/** An empty block keeps its frame: one sentence in a dashed slot. */
export function EmptySlot({ children }: { children: ReactNode }) {
  return <div className="rounded-md border border-dashed border-control px-4 py-3 text-muted">{children}</div>;
}

/** The whole screen has nothing to show yet: keep the title, put the first action where the data will be. */
export function NoDataYet({ title = "Overview" }: { title?: string }) {
  return (
    <>
      <PageHeader title={title} subtitle="No orders have been loaded yet." />
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-[60ch]">
            Import the month&rsquo;s exports (store orders, gateway payments and payouts, refunds, chargebacks, COD remittances and the
            bank statement) to see where the money went.
          </p>
          <Link href="/imports" className="btn btn-primary">
            Import files
          </Link>
        </div>
      </Panel>
    </>
  );
}

/** A flat grey bar standing in for a value at its real size; no shimmer. */
export function Skeleton({ className = "h-5 w-24" }: { className?: string }) {
  return <span aria-hidden className={`block rounded bg-raised ${className}`} />;
}

/** A loading card: the frame and title at once, grey bars where rows will be. */
export function PanelSkeleton({ title, rows = 5, className = "" }: { title?: string; rows?: number; className?: string }) {
  return (
    <Panel title={title} className={className}>
      <div className="flex flex-col">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center justify-between gap-6 border-b border-rule py-3 last:border-0">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-4 w-20" />
          </div>
        ))}
      </div>
    </Panel>
  );
}

/** A column heading; `num()` marks a column of figures, aligned like its values. */
type Heading = string | { label: string; num: true };
export const num = (label: string): Heading => ({ label, num: true });

/**
 * A data table. With `stack`, below 1024px each row becomes a small grid of
 * label and value, the label taken from the cell's data-label; give every cell one.
 */
export function Table({ head, children, minWidth, stack = false }: { head: Heading[]; children: ReactNode; minWidth?: number; stack?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className={`data-table ${stack ? "stack" : ""}`} style={minWidth ? { minWidth } : undefined}>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col" className={typeof h === "string" ? "" : "num"}>
                {typeof h === "string" ? h : h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** Where a record came from: file and line, so finance can open the export and find it. */
export function SourceRef({ source }: { source: { file: string; line: number } }) {
  return (
    <span className="font-mono text-xs whitespace-nowrap text-muted">
      {source.file}:{source.line}
    </span>
  );
}

/** An identifier: monospace at body size. */
export function Id({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`figures font-mono text-[13px] ${className}`}>{children}</span>;
}

export function OrderLink({ orderId }: { orderId: string | null }) {
  if (!orderId) return <span className="text-muted">–</span>;
  return (
    <Link
      href={`/orders/${encodeURIComponent(orderId)}`}
      className="font-mono text-[13px] font-medium underline decoration-control underline-offset-4 transition-colors hover:decoration-ink"
    >
      {orderId}
    </Link>
  );
}

/** A dash for a value that doesn't apply; real zeros are printed. */
export const Dash = () => <span className="text-muted">–</span>;
