import type { Metadata } from "next";
import { Fragment, Suspense } from "react";
import { CheckIcon } from "@/components/icons";
import { Id, num as numCol, PageHeader, Panel, PanelSkeleton, Skeleton, Table } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime, day, fileKindName, gatewayName, num, sentence } from "@/lib/format";
import type { DataSummary, ImportBatch } from "@/lib/types";
import { UploadForm } from "./upload-form";

export const metadata: Metadata = { title: "Imports · Payment reconciliation" };

// The upload Server Action waits while the API imports a whole month (5,000+
// rows a file); give it longer than a serverless platform's default.
export const maxDuration = 60;

// "Is this month's data in, and did my upload work?" The upload runs across
// the top; below it, the checklist of what a month needs sits beside the files
// that came in, so a missing file is seen at once.

export default function ImportsPage() {
  return (
    <Suspense fallback={<ImportsSkeleton />}>
      <Imports />
    </Suspense>
  );
}

const range = (from: string | null, to: string | null) => (from ? `${day(from)} – ${day(to)}` : undefined);
const breakdown = (groups: Array<{ status: string; count: number }>) => groups.map((g) => `${num(g.count)} ${sentence(g.status).toLowerCase()}`).join(", ");

async function Imports() {
  const [summary, batches] = await Promise.all([api<DataSummary>("/imports/summary"), api<ImportBatch[]>("/imports")]);
  const payments = (gateway: string) => summary.payments.filter((p) => p.gateway === gateway);
  const sum = (groups: Array<{ count: number }>) => groups.reduce((s, g) => s + g.count, 0);

  // What a month needs, in the order the money moves.
  const sources: Array<{ label: string; count: number; note?: string }> = [
    { label: "Store orders", count: summary.orders.count, note: range(summary.orders.from, summary.orders.to) },
    ...(["RAZORPAY", "CASHFREE"] as const).map((g) => ({ label: `${gatewayName(g)} payments`, count: sum(payments(g)), note: breakdown(payments(g)) || undefined })),
    { label: "Refunds", count: sum(summary.refunds), note: breakdown(summary.refunds) || undefined },
    { label: "Chargebacks", count: sum(summary.disputes), note: breakdown(summary.disputes) || undefined },
    {
      label: "Gateway payouts",
      count: summary.settlementLines.count,
      note: summary.settlementLines.count ? `${num(summary.settlementLines.batches)} payouts, ${range(summary.settlementLines.from, summary.settlementLines.to)}` : undefined,
    },
    { label: "COD remittances", count: summary.codRemittances.count, note: range(summary.codRemittances.from, summary.codRemittances.to) },
    { label: "Bank statement", count: summary.bankTransactions.count, note: range(summary.bankTransactions.from, summary.bankTransactions.to) },
  ];
  const loaded = sources.filter((s) => s.count > 0).length;
  const latestTo = [summary.orders.to, summary.settlementLines.to, summary.codRemittances.to, summary.bankTransactions.to].filter(Boolean).sort().at(-1) ?? null;
  // The latest files, a month's worth, grouped under the import that brought them in.
  const recent = latestFiles(batches, 9);
  const totalFiles = batches.reduce((n, b) => n + b.files.length, 0);

  return (
    <>
      <PageHeader
        title="Imports"
        subtitle={
          loaded === 0
            ? "Nothing loaded yet. Start with the month's store orders and bank statement."
            : `${loaded} of ${sources.length} kinds of record loaded${summary.orders.from ? `, from ${day(summary.orders.from)}` : ""}${latestTo ? ` to ${day(latestTo)}` : ""}.`
        }
      />

      <Panel title="Upload the month's exports">
        <UploadForm />
      </Panel>

      {/* 5 + 7 of 12 columns: what a month needs beside what came in, so a missing file is seen at once. */}
      <div className="grid gap-3 lg:grid-cols-12">
        {/* Stretched to the files beside it; the total sits at its foot. */}
        <Panel title="What's loaded" className="flex flex-col lg:col-span-5 [&>div]:flex [&>div]:flex-1 [&>div]:flex-col">
          <ul className="flex flex-col">
            {sources.map((s) => (
              <li key={s.label} className="flex items-start gap-3 border-t border-rule py-2.5 first:border-t-0 first:pt-0.5">
                <span
                  aria-hidden
                  className={`mt-0.5 flex size-4 flex-none items-center justify-center rounded-full ${s.count > 0 ? "bg-ink text-surface" : "ring-1 ring-control ring-inset"}`}
                >
                  {s.count > 0 ? <CheckIcon size={11} strokeWidth={2} /> : null}
                </span>
                <div className="min-w-0 flex-1">
                  <p>{s.label}</p>
                  <p className="truncate text-xs text-muted">{s.count > 0 ? (s.note ?? "–") : "Not loaded"}</p>
                </div>
                <p className={`figures text-right ${s.count > 0 ? "" : "text-muted"}`}>{num(s.count)}</p>
              </li>
            ))}
          </ul>
          <p className="mt-auto flex items-baseline justify-between gap-3 border-t border-border pt-3">
            <span className="text-muted">Rows loaded in all</span>
            <span className="figures font-medium">{num(sources.reduce((n, x) => n + x.count, 0))}</span>
          </p>
        </Panel>

        <Panel
          title="Recent imports"
          aside={totalFiles > 0 ? (totalFiles > recent.fileCount ? `Latest ${recent.fileCount} of ${num(totalFiles)} files` : `${num(totalFiles)} ${totalFiles === 1 ? "file" : "files"}`) : undefined}
          className="lg:col-span-7"
          flush
        >
          {recent.groups.length === 0 ? (
            <p className="px-5 pb-4 text-muted">Nothing imported yet. Files you upload appear here with their row counts.</p>
          ) : (
            <>
              <div className="hidden md:block">
              <Table head={["File", "Recognised as", numCol("Rows in"), numCol("Rejected")]} minWidth={520}>
                {recent.groups.map(({ batch, files }) => (
                  <Fragment key={batch.id}>
                    <tr>
                      <td colSpan={4} className="bg-raised !py-2 text-xs text-muted">
                        <span className="figures text-ink">{dateTime(batch.createdAt)}</span>, {via(batch.source)}
                      </td>
                    </tr>
                    {files.map((file) => (
                      <tr key={file.id}>
                        <td>
                          <Id>{file.filename}</Id>
                        </td>
                        <td className={file.kind ? "" : "text-negative"}>{fileKindName(file.kind)}</td>
                        <td className="num">{num(file.rowsImported)}</td>
                        <td className={`num ${file.rowsRejected > 0 ? "font-medium text-negative" : "text-muted"}`}>{num(file.rowsRejected)}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </Table>
              </div>
              {/* On a phone each file is one row: its name over what it was read as, its rows at the right. */}
              <div className="md:hidden">
                {recent.groups.map(({ batch, files }) => (
                  <Fragment key={batch.id}>
                    <p className="bg-raised px-4 py-2 text-xs text-muted">
                      <span className="figures text-ink">{dateTime(batch.createdAt)}</span>, {via(batch.source)}
                    </p>
                    <ul className="flex flex-col">
                      {files.map((file) => (
                        <li key={file.id} className="flex items-baseline justify-between gap-3 border-t border-rule px-4 py-2.5 first:border-t-0">
                          <div className="min-w-0">
                            <Id className="break-all">{file.filename}</Id>
                            <p className={`text-xs ${file.kind ? "text-muted" : "text-negative"}`}>{fileKindName(file.kind)}</p>
                          </div>
                          <p className="figures text-right whitespace-nowrap">
                            {num(file.rowsImported)}
                            {file.rowsRejected > 0 ? <span className="block text-xs font-medium text-negative">{num(file.rowsRejected)} rejected</span> : null}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </Fragment>
                ))}
              </div>
            </>
          )}
        </Panel>
      </div>
    </>
  );
}

/** How a batch arrived, in words. The API records "seed" or "upload". */
const via = (source: string) => (source === "seed" ? "loaded by the seed script" : source === "upload" ? "uploaded" : `via ${sentence(source).toLowerCase()}`);

/** The newest files up to a limit, still grouped by the import they came in. */
function latestFiles(batches: ImportBatch[], limit: number) {
  const groups: Array<{ batch: ImportBatch; files: ImportBatch["files"] }> = [];
  let fileCount = 0;
  for (const batch of batches) {
    if (fileCount >= limit) break;
    const files = batch.files.slice(0, limit - fileCount);
    groups.push({ batch, files });
    fileCount += files.length;
  }
  return { groups, fileCount };
}

function ImportsSkeleton() {
  return (
    <>
      <div className="mb-3 flex flex-col gap-2">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-5 w-[min(420px,90%)]" />
      </div>
      <PanelSkeleton title="Upload the month's exports" rows={2} />
      <div className="grid gap-3 lg:grid-cols-12">
        <PanelSkeleton title="What's loaded" rows={8} className="lg:col-span-5" />
        <PanelSkeleton title="Recent imports" rows={8} className="lg:col-span-7" />
      </div>
    </>
  );
}
