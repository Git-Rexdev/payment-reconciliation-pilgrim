import type { Metadata } from "next";
import { Suspense } from "react";
import { Mark } from "@/components/icons";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in · Payment reconciliation" };

// Two columns on the column grid: the form, and beside it what the dashboard
// answers once you're in, so the screen says what this is before it asks for a key.
export default function LoginPage() {
  return (
    <main className="column flex flex-1 flex-col py-6">
      <div className="flex h-8 items-center gap-2.5 text-[15px] font-medium tracking-[-0.01em]">
        <Mark />
        Payment reconciliation
      </div>
      <div className="grid flex-1 items-center gap-x-12 gap-y-10 py-12 lg:grid-cols-12">
        <section aria-labelledby="sign-in" className="rounded-lg border border-border bg-surface p-6 sm:p-8 lg:col-span-5">
          <h1 id="sign-in" className="text-2xl leading-8 font-medium tracking-[-0.01em]">
            Sign in
          </h1>
          <p className="mt-1.5 mb-6 text-[15px] leading-[22px] text-muted">Use the API key you were given.</p>
          <Suspense>
            <LoginForm />
          </Suspense>
        </section>

        <section aria-labelledby="inside" className="lg:col-span-6 lg:col-start-7">
          <h2 id="inside" className="text-base font-medium">
            A month of orders, followed into the bank
          </h2>
          <ol className="mt-4 flex flex-col">
            {[
              ["Store orders", "what should have come in"],
              ["Razorpay, Cashfree and the couriers", "what was charged and collected"],
              ["Payouts and remittances", "what was sent on, after fees, refunds and chargebacks"],
              ["The bank statement", "what actually arrived"],
            ].map(([what, why], i, all) => (
              <li key={what} className="relative flex gap-4 pb-5 last:pb-0">
                {i < all.length - 1 ? <span aria-hidden className="absolute top-5 bottom-0 left-[7px] w-0.5 bg-rule" /> : null}
                <span aria-hidden className={`mt-1 size-4 flex-none rounded-full ${i === all.length - 1 ? "bg-hue" : "bg-chart-ink"}`} />
                <p>
                  <span className="font-medium">{what}:</span> <span className="text-muted">{why}.</span>
                </p>
              </li>
            ))}
          </ol>
          <p className="mt-6 max-w-[52ch] text-muted">
            Every gap between them becomes an exception: which order or payment, how much money, and why, most urgent first.
          </p>
        </section>
      </div>
    </main>
  );
}
