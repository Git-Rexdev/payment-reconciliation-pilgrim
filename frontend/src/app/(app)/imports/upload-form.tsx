"use client";

import { useActionState, useState } from "react";
import { AlertIcon, CheckIcon, UploadIcon } from "@/components/icons";
import { num } from "@/lib/format";
import { uploadFiles, type UploadState } from "./actions";

const STATUS = {
  imported: { text: "Imported", color: "text-positive", Icon: CheckIcon },
  partial: { text: "Some rows rejected", color: "text-ink", Icon: AlertIcon },
  rejected: { text: "Not imported", color: "text-negative", Icon: AlertIcon },
} as const;

export function UploadForm() {
  const [state, formAction, pending] = useActionState<UploadState, FormData>(uploadFiles, {});
  const [chosen, setChosen] = useState<string[]>([]);
  // React resets the form once the upload finishes; reset the list of chosen names with it.
  const [shown, setShown] = useState(state);
  if (shown !== state) {
    setShown(state);
    setChosen([]);
  }
  return (
    <div className="flex flex-col gap-4">
      <form action={formAction} className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
        {/* The drop zone is the file input itself, stretched over it: drag files onto it or click to choose. */}
        <label className="relative flex min-h-24 flex-1 cursor-pointer items-center gap-4 rounded-md border border-dashed border-control bg-raised px-5 py-4 transition-colors hover:border-ink has-[:focus-visible]:border-hue">
          <UploadIcon size={20} className="flex-none text-muted" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium">{chosen.length ? `${chosen.length} ${chosen.length === 1 ? "file" : "files"} chosen` : "Drop CSV files here, or choose them"}</span>
            <span className="text-[13px] text-muted">
              {chosen.length
                ? chosen.join(", ")
                : "Any of the month’s exports, together or one at a time. Each file is recognised from its columns, so the names don’t matter. Importing a file again replaces its rows; nothing is counted twice."}
            </span>
          </span>
          <input
            type="file"
            name="files"
            accept=".csv,text/csv"
            multiple
            required
            onChange={(e) => setChosen(Array.from(e.target.files ?? [], (f) => f.name))}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
        <button type="submit" disabled={pending} className="btn btn-primary self-end disabled:opacity-70 sm:w-32 sm:self-center">
          {pending ? "Importing…" : "Import"}
        </button>
      </form>

      {state.error ? (
        <p role="alert" className="flex items-center gap-2 text-negative">
          <AlertIcon size={14} />
          {state.error}
        </p>
      ) : null}

      {state.result ? (
        <ul aria-live="polite" className="flex flex-col rounded-md border border-border">
          {state.result.files.map((f) => {
            const s = STATUS[f.status];
            const issues = [...f.errors, ...f.warnings];
            return (
              <li key={f.importFileId} className="border-t border-rule px-4 py-3 first:border-t-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="min-w-0">
                    <span className="font-mono text-[13px]">{f.filename}</span>
                    <span className="ml-2 text-muted">{f.label ?? "Unrecognised file"}</span>
                  </span>
                  <span className={`figures inline-flex items-center gap-1.5 font-medium ${s.color}`}>
                    <s.Icon size={14} />
                    {s.text}: {num(f.rowsImported)} rows in
                    {f.rowsRejected ? `, ${num(f.rowsRejected)} rejected` : ""}
                  </span>
                </div>
                {issues.length > 0 ? (
                  <ul className="mt-2 flex flex-col gap-0.5 text-xs text-muted">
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
