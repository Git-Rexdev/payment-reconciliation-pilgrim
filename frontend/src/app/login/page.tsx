import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in · Payment reconciliation" };

export default function LoginPage() {
  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <div className="w-full max-w-sm rounded-lg border border-hairline bg-surface p-6">
        <h1 className="text-lg font-semibold">Payment reconciliation</h1>
        <p className="mt-1 mb-5 text-sm text-ink-2">Sign in with the API key you were given.</p>
        <Suspense>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
