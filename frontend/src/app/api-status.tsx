"use client";

import { useEffect, useState } from "react";
import { API_URL } from "@/lib/api";

type Status = "checking" | "ok" | "db-down" | "unreachable";

const LABELS: Record<Status, { text: string; dot: string }> = {
  checking: { text: "Checking API…", dot: "bg-zinc-400" },
  ok: { text: "API and database connected", dot: "bg-emerald-500" },
  "db-down": { text: "API is up, database is unreachable", dot: "bg-amber-500" },
  unreachable: { text: "API is unreachable", dot: "bg-red-500" },
};

export function ApiStatus() {
  const [status, setStatus] = useState<Status>("checking");

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_URL}/health`, { signal: controller.signal, cache: "no-store" })
      .then((res) => setStatus(res.ok ? "ok" : res.status === 503 ? "db-down" : "unreachable"))
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setStatus("unreachable");
        return err;
      });
    return () => controller.abort();
  }, []);

  const { text, dot } = LABELS[status];
  return (
    <p className="flex items-center gap-2 text-sm text-zinc-700" role="status">
      <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden="true" />
      {text}
      <span className="text-zinc-400">({API_URL})</span>
    </p>
  );
}
