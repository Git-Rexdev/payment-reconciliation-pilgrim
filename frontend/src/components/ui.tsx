import Link from "next/link";
import type { ReactNode } from "react";
import type { Severity } from "@/lib/types";

export function Card({ title, aside, children, className = "" }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-hairline bg-surface ${className}`}>
      {title || aside ? (
        <header className="flex items-baseline justify-between gap-4 border-b border-hairline px-5 py-3">
          {title ? <h2 className="text-sm font-semibold">{title}</h2> : <span />}
          {aside ? <div className="text-sm text-ink-2">{aside}</div> : null}
        </header>
      ) : null}
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-ink-2">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
    </div>
  );
}

const SEVERITY: Record<Severity, { label: string; color: string }> = {
  high: { label: "High", color: "bg-critical" },
  medium: { label: "Medium", color: "bg-serious" },
  low: { label: "Low", color: "bg-warning" },
};

/** Colour never stands alone: a shaped mark plus the word. */
export function SeverityLabel({ severity }: { severity: Severity }) {
  const { label, color } = SEVERITY[severity];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm">
      <span aria-hidden className={`inline-block size-2.5 rotate-45 rounded-[2px] ${color}`} />
      {label}
    </span>
  );
}

export function StatusText({ tone, children }: { tone: "good" | "critical"; children: ReactNode }) {
  const mark = tone === "good" ? "✓" : "!";
  const color = tone === "good" ? "text-good-ink" : "text-critical-ink";
  return (
    <span className={`inline-flex items-center gap-1.5 font-medium ${color}`}>
      <span aria-hidden className="font-bold">
        {mark}
      </span>
      {children}
    </span>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-axis bg-surface px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children ? <div className="mt-2 text-sm text-ink-2">{children}</div> : null}
    </div>
  );
}

export function ErrorState({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : String(error);
  return (
    <div role="alert" className="rounded-lg border border-critical/40 bg-surface px-5 py-4 text-sm">
      <StatusText tone="critical">Something went wrong</StatusText>
      <p className="mt-1 text-ink-2">{message}</p>
    </div>
  );
}

export function NoDataYet() {
  return (
    <EmptyState title="No data loaded yet">
      <Link href="/imports" className="text-accent-ink underline underline-offset-2">
        Import the month&rsquo;s files
      </Link>{" "}
      to see the reconciliation.
    </EmptyState>
  );
}

export function Skeleton({ className = "h-40" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-lg bg-surface-2 ${className}`} />;
}

/** A label and one figure. */
export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="rounded-lg border border-hairline bg-surface px-4 py-3">
      <p className="text-sm text-ink-2">{label}</p>
      <p className="mt-1 text-lg font-semibold">{value}</p>
      {note ? <p className="mt-0.5 text-xs text-ink-2">{note}</p> : null}
    </div>
  );
}

/** A column heading; `right()` marks a column of figures, aligned like its values. */
type Heading = string | { label: string; right: true };
export const right = (label: string): Heading => ({ label, right: true });

export function Table({ head, children }: { head: Heading[]; children: ReactNode }) {
  return (
    <div className="-mx-5 -mb-4 overflow-x-auto">
      <table className="figures w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-hairline text-left text-ink-2">
            {head.map((h, i) => (
              <th key={i} scope="col" className={`px-5 py-2 font-medium whitespace-nowrap ${typeof h === "string" ? "" : "text-right"}`}>
                {typeof h === "string" ? h : h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr:last-child>td]:border-b-0">{children}</tbody>
      </table>
    </div>
  );
}

export const td = "px-5 py-2 align-top border-b border-hairline";
export const tdNum = `${td} text-right whitespace-nowrap`;

export function SourceRef({ source }: { source: { file: string; line: number } }) {
  return (
    <span className="font-mono text-xs whitespace-nowrap text-ink-2">
      {source.file}:{source.line}
    </span>
  );
}

export function OrderLink({ orderId }: { orderId: string | null }) {
  if (!orderId) return <span className="text-ink-2">–</span>;
  return (
    <Link href={`/orders/${encodeURIComponent(orderId)}`} className="font-mono text-accent-ink underline-offset-2 hover:underline">
      {orderId}
    </Link>
  );
}
