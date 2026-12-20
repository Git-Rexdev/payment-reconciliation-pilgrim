import { apiFetch } from "@/lib/api";

// Streams the API's exceptions.csv to the browser. The download goes through
// here so the API key stays on the server (re-checked on every request).
export async function GET(request: Request) {
  const period = new URL(request.url).searchParams.get("period");
  const query = period && /^\d{4}-\d{2}$/.test(period) ? `?period=${period}` : "";
  const res = await apiFetch(`/recon/exceptions.csv${query}`);
  if (!res.ok) return new Response(await res.text(), { status: res.status });
  return new Response(res.body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": res.headers.get("Content-Disposition") ?? 'attachment; filename="exceptions.csv"',
      "Cache-Control": "no-store",
    },
  });
}
