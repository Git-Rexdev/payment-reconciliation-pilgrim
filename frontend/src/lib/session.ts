import "server-only";
import { cookies } from "next/headers";

// The dashboard signs in with the API key itself. It is kept in an httpOnly
// cookie, so page scripts can't read it, and only the Next.js server sends it
// on to the API. The browser never talks to the API directly.
export const SESSION_COOKIE = "recon_api_key";

export async function getApiKey(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

export async function setApiKey(key: string) {
  (await cookies()).set(SESSION_COOKIE, key, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7, // a week
  });
}

export async function clearApiKey() {
  (await cookies()).delete(SESSION_COOKIE);
}
