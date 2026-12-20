"use client";

import { useActionState } from "react";
import { useSearchParams } from "next/navigation";
import { signIn, type SignInState } from "@/app/actions";

export function LoginForm() {
  const [state, formAction, pending] = useActionState<SignInState, FormData>(signIn, {});
  const expired = useSearchParams().get("expired");
  const message = state.error ?? (expired ? "The saved key no longer works. Enter it again." : undefined);
  return (
    <form action={formAction} className="flex flex-col gap-3">
      <label htmlFor="apiKey" className="text-sm font-medium">
        API key
      </label>
      <input
        id="apiKey"
        name="apiKey"
        type="password"
        autoComplete="current-password"
        required
        aria-describedby={message ? "login-message" : undefined}
        className="rounded-md border border-hairline bg-surface px-3 py-2 font-mono text-sm"
      />
      {message ? (
        <p id="login-message" role="alert" className="text-sm text-critical-ink">
          {message}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="mt-1 rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-ink disabled:opacity-60"
      >
        {pending ? "Checking…" : "Sign in"}
      </button>
    </form>
  );
}
