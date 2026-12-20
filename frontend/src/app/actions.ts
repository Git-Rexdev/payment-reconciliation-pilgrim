"use server";

import { redirect } from "next/navigation";
import { API_URL } from "@/lib/api";
import { clearApiKey, setApiKey } from "@/lib/session";

export interface SignInState {
  error?: string;
}

/** Checks the key against the API before keeping it, so a typo fails here, not on every page. */
export async function signIn(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const key = String(formData.get("apiKey") ?? "").trim();
  if (!key) return { error: "Enter the API key." };

  let status: number;
  try {
    const res = await fetch(`${API_URL}/imports/summary`, { headers: { Authorization: `Bearer ${key}` }, cache: "no-store" });
    status = res.status;
  } catch {
    return { error: `Can't reach the API at ${API_URL}. Is it running?` };
  }
  if (status === 401) return { error: "That key isn't valid." };
  if (status >= 400) return { error: `The API answered ${status}. Try again in a moment.` };

  await setApiKey(key);
  redirect("/");
}

export async function signOut() {
  await clearApiKey();
  redirect("/login");
}
