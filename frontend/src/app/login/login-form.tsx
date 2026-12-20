"use client";

import { useActionState } from "react";
import { useSearchParams } from "next/navigation";
import { signIn, type SignInState } from "@/app/actions";
import { AlertIcon } from "@/components/icons";

export function LoginForm() {
  const [state, formAction, pending] = useActionState<SignInState, FormData>(signIn, {});
  const expired = useSearchParams().get("expired");
  const message = state.error ?? (expired ? "The saved key no longer works. Enter it again." : undefined);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <label htmlFor="apiKey" className="font-medium">
        API key
      </label>
      <input
        id="apiKey"
        name="apiKey"
        type="password"
        autoComplete="current-password"
        required
        aria-describedby={message ? "login-message" : "login-hint"}
        className="input h-10 font-mono"
      />
      {message ? (
        <p id="login-message" role="alert" className="flex items-center gap-1.5 text-negative">
          <AlertIcon size={14} className="flex-none" />
          {message}
        </p>
      ) : (
        <p id="login-hint" className="text-[13px] text-muted">
          Kept in a cookie only this dashboard&rsquo;s server can read.
        </p>
      )}
      <button type="submit" disabled={pending} className="btn btn-primary mt-4 h-10 w-full disabled:opacity-70">
        {pending ? "Checking…" : "Sign in"}
      </button>
    </form>
  );
}
