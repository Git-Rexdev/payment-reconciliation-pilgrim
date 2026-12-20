"use client";

import { useActionState } from "react";
import { AlertIcon, CheckIcon } from "@/components/icons";
import type { Alert } from "@/lib/types";
import { retryAlert, sendTestAlert, type AlertActionState } from "./actions";

export function TestAlertButton({ slackConfigured }: { slackConfigured: boolean }) {
  const [state, action, pending] = useActionState<AlertActionState>(sendTestAlert, {});
  return (
    <form action={action} className="flex flex-wrap items-center justify-end gap-3">
      {pending ? null : state.error ? (
        <span role="alert" className="inline-flex items-center gap-1.5 text-negative">
          <AlertIcon size={14} />
          {state.error}
        </span>
      ) : state.outcome ? (
        <Outcome {...state.outcome} />
      ) : null}
      <button
        type="submit"
        disabled={pending || !slackConfigured}
        title={slackConfigured ? undefined : "Set SLACK_WEBHOOK_URL on the API first"}
        className="btn btn-primary disabled:bg-secondary disabled:text-muted"
      >
        {pending ? "Sending…" : "Send a test message"}
      </button>
    </form>
  );
}

export function RetryAlertButton({ id }: { id: number }) {
  const [state, action, pending] = useActionState<AlertActionState>(() => retryAlert(id), {});
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <button type="submit" disabled={pending} className="btn btn-secondary btn-small disabled:opacity-70">
        {pending ? "Queuing…" : "Send again"}
      </button>
      {state.error ? (
        <span role="alert" className="text-xs text-negative">
          {state.error}
        </span>
      ) : null}
    </form>
  );
}

function Outcome({ status, lastError }: Pick<Alert, "status" | "lastError">) {
  if (status === "SENT")
    return (
      <span className="inline-flex items-center gap-1.5 font-medium text-positive">
        <CheckIcon size={14} />
        Slack took it. Check the channel.
      </span>
    );
  if (status === "SKIPPED") return <span className="text-muted">Recorded, not sent: Slack isn&rsquo;t set up.</span>;
  return (
    <span role="alert" className="inline-flex items-center gap-1.5 text-negative">
      <AlertIcon size={14} />
      {lastError ? `${lastError}.` : "Still waiting for Slack."}
      {status === "PENDING" ? " It will be tried again." : ""}
    </span>
  );
}
