"use client";

import { useActionState } from "react";
import { num } from "@/lib/format";
import { uploadFiles, type UploadState } from "./actions";

const STATUS = {
  imported: { text: "Imported", color: "text-good-ink", mark: "✓" },
  partial: { text: "Some rows rejected", color: "text-ink", mark: "!" },
  rejected: { text: "Not imported", color: "text-critical-ink", mark: "✕" },
} as const;

export function UploadForm() {
  const [state, formAction, pending] = useActionState<UploadState, FormData>(uploadFiles, {});
  return (
    <div className="flex flex-col gap-4">
      <form action={formAction} className="flex flex-wrap items-center gap-3 text-sm">
        <input
          type="file"
          name="files"
          accept=".csv,text/csv"
          multiple
          required
          className="max-w-full text-sm file:mr-3 file:rounded-md file:border file:border-hairline file:bg-surface-2 file:px-3 file:py-1.5 file:text-ink"
        />
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-accent px-4 py-1.5 font-medium text-white hover:bg-accent-ink disabled:opacity-60"
        >
          {pending ? "Importing…" : "Import"}
        </button>
      </form>
      <p className="text-xs text-ink-2">
        Any of the month&rsquo;s exports, in one go or one at a time. Each file&rsquo;s type is recognised from its columns, not its
        name. Re-importing a file replaces its rows rather than adding them twice.
      </p>

      {state.error ? (
        <p role="alert" className="text-sm text-critical-ink">
          {state.error}
        </p>
      ) : null}

      {state.result ? (
        <ul aria-live="polite" className="flex flex-col divide-y divide-hairline rounded-md border border-hairline text-sm">
          {state.result.files.map((f) => {
            const s = STATUS[f.status];
            const issues = [...f.errors, ...f.warnings];
            return (
              <li key={f.importFileId} className="px-4 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span>
                    <span className="font-mono text-xs">{f.filename}</span>
                    <span className="ml-2 text-ink-2">{f.label ?? "Unrecognised file"}</span>
                  </span>
                  <span className={`font-medium ${s.color}`}>
                    <span aria-hidden className="mr-1">
                      {s.mark}
                    </span>
                    {s.text}: {num(f.rowsImported)} rows in
                    {f.rowsRejected ? `, ${num(f.rowsRejected)} rejected` : ""}
                  </span>
                </div>
                {issues.length > 0 ? (
                  <ul className="mt-2 flex flex-col gap-0.5 text-xs text-ink-2">
                    {issues.slice(0, 8).map((issue, i) => (
                      <li key={i}>
                        {issue.line ? `Line ${issue.line}` : "File"}
                        {issue.column ? `, ${issue.column}` : ""}: {issue.message}
                      </li>
                    ))}
                    {issues.length > 8 ? <li>…and {issues.length - 8} more</li> : null}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
