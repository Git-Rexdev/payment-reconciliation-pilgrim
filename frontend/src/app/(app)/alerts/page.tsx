import type { Metadata } from "next";
import { Suspense } from "react";
import { Kpi, KpiStrip, num as numCol, PageHeader, Panel, PanelSkeleton, Skeleton, StatusText, Table } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime, num } from "@/lib/format";
import type { Alert, AlertList, AlertStatus } from "@/lib/types";
import { RetryAlertButton, TestAlertButton } from "./alert-buttons";

export const metadata: Metadata = { title: "Slack alerts · Payment reconciliation" };

// "Did Slack get every alert?" Each alert is saved first, then sent, so its
// delivery can be followed here and retried when Slack refused it.

export default function AlertsPage() {
  return (
    <Suspense fallback={<AlertsSkeleton />}>
      <Alerts />
    </Suspense>
  );
}

const KIND: Record<Alert["kind"], string> = {
  EXCEPTIONS_CHANGED: "Exceptions changed",
  WEBHOOKS_REJECTED: "Webhooks turned away",
  TEST: "Test message",
};

async function Alerts() {
  const { slackConfigured, byStatus, alerts } = await api<AlertList>("/alerts?limit=100");
  // A failed or unsent alert can be sent again, once Slack is set up; the column shows only when one can.
  const canRetry = (a: Alert) => slackConfigured && (a.status === "FAILED" || a.status === "SKIPPED");
  const anyRetry = alerts.some(canRetry);
  const count = (status: AlertStatus) => byStatus.find((s) => s.status === status)?.count ?? 0;
  const failed = count("FAILED");

  return (
    <>
      <PageHeader
        title="Slack alerts"
        subtitle={
          slackConfigured ? (
            <>
              <StatusText tone="good">Sending to Slack.</StatusText>{" "}
              {failed > 0 ? `${num(failed)} ${failed === 1 ? "alert" : "alerts"} failed and can be sent again.` : "Nothing has failed."}
            </>
          ) : (
            <>
              <StatusText tone="bad">Slack isn&rsquo;t set up,</StatusText> so alerts are recorded here but not sent. Set{" "}
              <code className="font-mono text-[13px]">SLACK_WEBHOOK_URL</code> on the API.
            </>
          )
        }
        actions={<TestAlertButton slackConfigured={slackConfigured} />}
      />

      <KpiStrip label="Delivery">
        <Kpi label="Sent" value={num(count("SENT"))} note="Slack took it" tone={count("SENT") ? undefined : "muted"} />
        <Kpi label="Waiting to send" value={num(count("PENDING"))} note="Queued, or waiting to try again" tone={count("PENDING") ? undefined : "muted"} />
        <Kpi label="Failed" value={num(failed)} note="Slack refused, or an hour of tries ran out" tone={failed ? "negative" : "muted"} />
        <Kpi label="Not sent" value={num(count("SKIPPED"))} note="Raised while Slack wasn't set up" tone={count("SKIPPED") ? undefined : "muted"} />
      </KpiStrip>

      {/* 8 + 4 of 12 columns: the alerts, and beside them what raises one. */}
      <div className="grid items-start gap-3 lg:grid-cols-12">
        <Panel title="Latest alerts" aside={alerts.length ? `${num(alerts.length)} shown` : undefined} flush className="lg:col-span-8">
          {alerts.length === 0 ? (
            <p className="px-5 pb-3 text-muted">None yet. The first import or burst of webhooks that changes the exception list raises one.</p>
          ) : (
            <Table stack head={["Raised", "Alert", "Delivery", numCol("Tries"), ...(anyRetry ? [""] : [])]} minWidth={640}>
              {alerts.map((a) => (
                <tr key={a.id}>
                  <td data-label="Raised" className="whitespace-nowrap text-muted">{dateTime(a.createdAt)}</td>
                  <td data-label="Alert" className="wide">
                    <p>{a.summary}</p>
                    <p className="mt-0.5 text-xs text-muted">{KIND[a.kind]}</p>
                  </td>
                  <td data-label="Delivery">
                    <Delivery alert={a} />
                  </td>
                  <td data-label="Tries" className={`num ${a.attempts ? "" : "text-muted"}`}>{a.attempts}</td>
                  {anyRetry ? <td data-label="" className="text-right">{canRetry(a) ? <RetryAlertButton id={a.id} /> : null}</td> : null}
                </tr>
              ))}
            </Table>
          )}
        </Panel>

        <Panel title="What raises an alert" className="lg:col-span-4">
          <ul className="flex flex-col gap-3">
            <li>
              <p className="font-medium">The exception list changes</p>
              <p className="mt-0.5 text-muted">New exceptions, with the most urgent listed and linked here, and alerted ones that newer data has cleared. Each is reported once.</p>
            </li>
            <li className="border-t border-rule pt-3">
              <p className="font-medium">A webhook is turned away</p>
              <p className="mt-0.5 text-muted">Forged or malformed requests, grouped per burst.</p>
            </li>
            <li className="border-t border-rule pt-3">
              <p className="font-medium">When Slack is down</p>
              <p className="mt-0.5 text-muted">The alert waits and is tried again with a growing delay, for about an hour.</p>
            </li>
          </ul>
        </Panel>
      </div>
    </>
  );
}

/** "in 28 s", "in 4 min": retries are seconds to minutes apart, so a clock time says too little. */
function fromNow(iso: string): string {
  const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  if (seconds <= 5) return "any moment";
  return seconds < 90 ? `in ${seconds} s` : `in ${Math.round(seconds / 60)} min`;
}

function Delivery({ alert }: { alert: Alert }) {
  switch (alert.status) {
    case "SENT":
      return (
        <>
          <StatusText tone="good">Sent</StatusText>
          <p className="mt-0.5 text-xs whitespace-nowrap text-muted">{dateTime(alert.sentAt)}</p>
        </>
      );
    case "FAILED":
      return (
        <>
          <StatusText tone="bad">Failed</StatusText>
          {alert.lastError ? <p className="mt-0.5 text-xs text-muted">{alert.lastError}</p> : null}
        </>
      );
    case "SKIPPED":
      return (
        <>
          <span className="font-medium text-muted">Not sent</span>
          <p className="mt-0.5 text-xs whitespace-nowrap text-muted">Slack wasn&rsquo;t set up</p>
        </>
      );
    case "PENDING":
      return alert.attempts === 0 ? (
        <StatusText tone="waiting">Queued</StatusText>
      ) : (
        <>
          <StatusText tone="waiting">Next try {fromNow(alert.nextAttemptAt)}</StatusText>
          {alert.lastError ? <p className="mt-0.5 text-xs text-muted">{alert.lastError}</p> : null}
        </>
      );
  }
}

function AlertsSkeleton() {
  return (
    <>
      <div className="mb-3 flex flex-col gap-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-5 w-[min(480px,90%)]" />
      </div>
      <Skeleton className="h-[98px] w-full rounded-lg" />
      <div className="grid items-start gap-3 lg:grid-cols-12">
        <PanelSkeleton title="Latest alerts" rows={5} className="lg:col-span-8" />
        <PanelSkeleton title="What raises an alert" rows={3} className="lg:col-span-4" />
      </div>
    </>
  );
}
