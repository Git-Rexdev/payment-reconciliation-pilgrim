import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, PageHeader, right, Skeleton, Stat, StatusText, Table, td, tdNum } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime, num } from "@/lib/format";
import type { Alert, AlertList, AlertStatus } from "@/lib/types";
import { RetryAlertButton, TestAlertButton } from "./alert-buttons";

export const metadata: Metadata = { title: "Slack alerts · Payment reconciliation" };

export default function AlertsPage() {
  return (
    <>
      <PageHeader
        title="Slack alerts"
        subtitle="Changes to the exception list (new ones, and ones newer data has cleared) and rejected webhooks are posted to Slack. Each alert is saved first, then sent; if Slack is down or busy it's tried again with a growing delay for about an hour."
        actions={<TestAlertButton />}
      />
      <Suspense fallback={<Skeleton className="h-[24rem]" />}>
        <Alerts />
      </Suspense>
    </>
  );
}

const KIND: Record<Alert["kind"], string> = {
  EXCEPTIONS_CHANGED: "Exceptions",
  WEBHOOKS_REJECTED: "Rejected webhooks",
  TEST: "Test",
};

async function Alerts() {
  const { slackConfigured, byStatus, alerts } = await api<AlertList>("/alerts?limit=100");
  const count = (status: AlertStatus) => byStatus.find((s) => s.status === status)?.count ?? 0;

  return (
    <>
      <p className="text-sm">
        {slackConfigured ? (
          <StatusText tone="good">Sending to Slack</StatusText>
        ) : (
          <>
            <StatusText tone="critical">Slack isn&rsquo;t set up</StatusText>
            <span className="ml-2 text-ink-2">
              Alerts are recorded here but not sent. Set SLACK_WEBHOOK_URL on the API to an incoming-webhook URL.
            </span>
          </>
        )}
      </p>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Sent" value={num(count("SENT"))} />
        <Stat label="Waiting to send" value={num(count("PENDING"))} note="Queued, or waiting to try again" />
        <Stat label="Failed" value={num(count("FAILED"))} note="Slack refused, or an hour of tries ran out" />
        <Stat label="Not sent" value={num(count("SKIPPED"))} note="Raised while Slack wasn't set up" />
      </div>

      <Card title="Latest alerts">
        {alerts.length === 0 ? (
          <p className="text-sm text-ink-2">
            None yet. An alert is raised when an import or a burst of webhooks changes the exception list, and when a webhook
            is turned away.
          </p>
        ) : (
          <Table head={["Raised", "What", "Status", right("Tries"), ""]}>
            {alerts.map((a) => (
              <tr key={a.id}>
                <td className={`${td} whitespace-nowrap`}>{dateTime(a.createdAt)}</td>
                <td className={td}>
                  <p>{a.summary}</p>
                  <p className="text-xs text-ink-2">{KIND[a.kind]}</p>
                </td>
                <td className={td}>
                  <Delivery alert={a} />
                </td>
                <td className={tdNum}>{a.attempts}</td>
                <td className={`${td} text-right`}>
                  {slackConfigured && (a.status === "FAILED" || a.status === "SKIPPED") ? <RetryAlertButton id={a.id} /> : null}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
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
          <p className="text-xs whitespace-nowrap text-ink-2">{dateTime(alert.sentAt)}</p>
        </>
      );
    case "FAILED":
      return (
        <>
          <StatusText tone="critical">Failed</StatusText>
          {alert.lastError ? <p className="text-xs text-ink-2">{alert.lastError}</p> : null}
        </>
      );
    case "SKIPPED":
      return (
        <>
          <span className="font-medium text-ink-2">Not sent</span>
          <p className="text-xs text-ink-2">Slack wasn&rsquo;t set up</p>
        </>
      );
    case "PENDING":
      return alert.attempts === 0 ? (
        <span className="font-medium text-ink-2">Queued</span>
      ) : (
        <>
          <span className="font-medium">
            <span aria-hidden className="font-bold">
              ↻{" "}
            </span>
            Next try {fromNow(alert.nextAttemptAt)}
          </span>
          {alert.lastError ? <p className="text-xs text-ink-2">{alert.lastError}</p> : null}
        </>
      );
  }
}
