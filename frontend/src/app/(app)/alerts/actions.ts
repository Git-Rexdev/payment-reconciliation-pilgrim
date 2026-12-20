"use server";

import { revalidatePath } from "next/cache";
import { api, apiFetch, messageOf } from "@/lib/api";
import type { Alert, AlertList } from "@/lib/types";

export interface AlertActionState {
  error?: string;
  /** How the test message went, once known. */
  outcome?: Pick<Alert, "status" | "lastError">;
}

const POLLS = 8;
const POLL_MS = 500;

/** The alert once the API has tried to send it, or as it stands after a few seconds. */
async function settled(id: number): Promise<Alert | undefined> {
  let alert: Alert | undefined;
  for (let i = 0; i < POLLS; i++) {
    alert = (await api<AlertList>("/alerts?limit=20")).alerts.find((a) => a.id === id);
    if (!alert || alert.status !== "PENDING" || alert.lastError) return alert;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  return alert;
}

/** Queues a test message and waits briefly to say whether Slack took it. */
export async function sendTestAlert(): Promise<AlertActionState> {
  const res = await apiFetch("/alerts/test", { method: "POST" });
  if (!res.ok) return { error: await messageOf(res) };
  const created = (await res.json()) as Alert;
  const alert = (await settled(created.id)) ?? created;
  revalidatePath("/alerts");
  return { outcome: { status: alert.status, lastError: alert.lastError } };
}

/** Puts a failed or unsent alert back in the queue. */
export async function retryAlert(id: number): Promise<AlertActionState> {
  const res = await apiFetch(`/alerts/${id}/retry`, { method: "POST" });
  if (!res.ok) return { error: await messageOf(res) };
  await settled(id);
  revalidatePath("/alerts");
  return {};
}
