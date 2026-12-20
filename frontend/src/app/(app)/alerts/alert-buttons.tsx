"use client";

import { useActionState } from "react";
import type { Alert } from "@/lib/types";
import { retryAlert, sendTestAlert, type AlertActionState } from "./actions";

export function TestAlertButton() {
  const [state, action, pending] = useActionState<AlertActionState>(sendTestAlert, {});
  return (
    <form action={action} className="flex items-center gap-3 text-sm">
      {pending ? null : state.error ? (
        <span role="alert" className="text-critical-ink">
          {state.error}
        </span>
      ) : state.outcome ? (
        <Outcome {...state.outcome} />
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-hairline bg-surface px-3 py-1.5 font-medium hover:bg-surface-2 disabled:opacity-60"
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
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-hairline px-2.5 py-1 text-xs font-medium hover:bg-surface-2 disabled:opacity-60"
      >
        {pending ? "Queuing…" : "Try again"}
      </button>
      {state.error ? (
        <span role="alert" className="text-xs text-critical-ink">
          {state.error}
        </span>
      ) : null}
    </form>
  );
}

function Outcome({ status, lastError }: Pick<Alert, "status" | "lastError">) {
  if (status === "SENT") return <span className="font-medium text-good-ink">✓ Slack took it. Check the channel.</span>;
  if (status === "SKIPPED") return <span className="text-ink-2">Recorded, not sent: Slack isn&rsquo;t set up.</span>;
  return (
    <span role="alert" className="text-critical-ink">
      ! {lastError ? `${lastError}.` : "Still waiting for Slack."}
      {status === "PENDING" ? " It will be tried again." : ""}
    </span>
  );
}
