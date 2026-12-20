import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, PageHeader, right, Skeleton, Table, td, tdNum } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime, day, fileKindName, gatewayName, num, sentence } from "@/lib/format";
import type { DataSummary, ImportBatch } from "@/lib/types";
import { UploadForm } from "./upload-form";

export const metadata: Metadata = { title: "Imports · Payment reconciliation" };

// The upload Server Action waits while the API imports a whole month (5,000+
// rows a file); give it longer than a serverless platform's default.
export const maxDuration = 60;

export default function ImportsPage() {
  return (
    <>
      <PageHeader title="Imports" subtitle="Load the month's exports: store orders, gateway payments and payouts, refunds, chargebacks, COD remittances, bank statement." />
      <Card title="Upload CSV files">
        <UploadForm />
      </Card>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Loaded />
      </Suspense>
    </>
  );
}

const range = (from: string | null, to: string | null) => (from ? `${day(from)} – ${day(to)}` : "–");

async function Loaded() {
  const [summary, batches] = await Promise.all([api<DataSummary>("/imports/summary"), api<ImportBatch[]>("/imports")]);
  const payments = (gateway: string) => summary.payments.filter((p) => p.gateway === gateway);
  const breakdown = (groups: Array<{ status: string; count: number }>) => groups.map((g) => `${num(g.count)} ${sentence(g.status).toLowerCase()}`).join(", ");

  const rows: Array<[string, number, string, string]> = [
    ["Store orders", summary.orders.count, range(summary.orders.from, summary.orders.to), ""],
    ...(["RAZORPAY", "CASHFREE"] as const).map((g): [string, number, string, string] => [
      `${gatewayName(g)} payments`,
      payments(g).reduce((s, p) => s + p.count, 0),
      "",
      breakdown(payments(g)),
    ]),
    ["Refunds", summary.refunds.reduce((s, r) => s + r.count, 0), "", breakdown(summary.refunds)],
    ["Chargebacks", summary.disputes.reduce((s, r) => s + r.count, 0), "", breakdown(summary.disputes)],
    ["Payout lines", summary.settlementLines.count, range(summary.settlementLines.from, summary.settlementLines.to), `${num(summary.settlementLines.batches)} payouts`],
    ["COD remittances", summary.codRemittances.count, range(summary.codRemittances.from, summary.codRemittances.to), ""],
    ["Bank statement lines", summary.bankTransactions.count, range(summary.bankTransactions.from, summary.bankTransactions.to), ""],
  ];

  return (
    <>
      <Card title="What's loaded">
        <Table head={["Source", right("Rows"), "Dates", "Breakdown"]}>
          {rows.map(([label, count, dates, note]) => (
            <tr key={label}>
              <td className={td}>{label}</td>
              <td className={tdNum}>{num(count)}</td>
              <td className={`${td} whitespace-nowrap`}>{dates || "–"}</td>
              <td className={`${td} text-ink-2`}>{note || "–"}</td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card title="Recent imports">
        {batches.length === 0 ? (
          <p className="text-sm text-ink-2">Nothing imported yet.</p>
        ) : (
          <Table head={["When", "Via", "File", "Type", right("Rows in"), right("Rejected")]}>
            {batches.flatMap((b) =>
              b.files.map((f, i) => (
                <tr key={f.id}>
                  <td className={`${td} whitespace-nowrap`}>{i === 0 ? dateTime(b.createdAt) : ""}</td>
                  <td className={td}>{i === 0 ? sentence(b.source) : ""}</td>
                  <td className={`${td} font-mono text-xs`}>{f.filename}</td>
                  <td className={td}>{fileKindName(f.kind)}</td>
                  <td className={tdNum}>{num(f.rowsImported)}</td>
                  <td className={tdNum}>{num(f.rowsRejected)}</td>
                </tr>
              )),
            )}
          </Table>
        )}
      </Card>
    </>
  );
}
