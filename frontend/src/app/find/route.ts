import { NextResponse } from "next/server";

// The top bar's "Find an order" box submits here (a plain GET form, so it
// works without JavaScript). It goes straight to the order's trail, which says
// so when nothing in the data mentions that id.
export function GET(request: Request) {
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  const target = q ? `/orders/${encodeURIComponent(q)}` : "/exceptions";
  return NextResponse.redirect(new URL(target, url), 303);
}
