"use server";

import { revalidatePath } from "next/cache";
import { apiFetch, messageOf } from "@/lib/api";
import type { ImportResult } from "@/lib/types";

export interface UploadState {
  result?: ImportResult;
  error?: string;
}

/** Forwards the chosen CSVs to the API, which detects each file's type from its columns. */
export async function uploadFiles(_prev: UploadState, formData: FormData): Promise<UploadState> {
  const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return { error: "Choose one or more CSV files." };

  const body = new FormData();
  for (const file of files) body.append("files", file, file.name);
  const res = await apiFetch("/imports", { method: "POST", body });
  if (!res.ok) return { error: await messageOf(res) };
  const result = (await res.json()) as ImportResult;
  revalidatePath("/", "layout"); // every page now shows the new data, not a prefetched copy
  return { result };
}
