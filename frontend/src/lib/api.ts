import "server-only";
import { redirect } from "next/navigation";
import { getApiKey } from "./session";

// Base URL of the NestJS API, read on the server only (set API_URL in Vercel).
export const API_URL = (process.env.API_URL ?? "http://localhost:4000").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function messageOf(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string | string[] };
    if (Array.isArray(body.message)) return body.message.join("; ");
    if (body.message) return body.message;
  } catch {
    // not JSON
  }
  return `The API answered ${res.status}`;
}

/** Calls the API with the signed-in key. No key, or a key the API refuses: back to sign-in. */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const key = await getApiKey();
  if (!key) redirect("/login");
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${key}` },
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, `Can't reach the API at ${API_URL}`);
  }
  if (res.status === 401) redirect("/login?expired=1");
  return res;
}

export async function api<T>(path: string): Promise<T> {
  const res = await apiFetch(path);
  if (!res.ok) throw new ApiError(res.status, await messageOf(res));
  return (await res.json()) as T;
}

/** For pages that have something useful to say when there's no data yet. */
export async function apiOrNull<T>(path: string): Promise<T | null> {
  try {
    return await api<T>(path);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export { messageOf };
