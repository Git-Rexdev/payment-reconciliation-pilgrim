import { ApiStatus } from "./api-status";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-6 py-16">
      <h1 className="text-2xl font-semibold text-zinc-900">Payment reconciliation</h1>
      <p className="text-zinc-600">
        Orders, gateway payments, settlements, COD remittances and the bank statement, matched
        so finance can see what came in, what is still on its way, and what went wrong.
      </p>
      <ApiStatus />
    </main>
  );
}
