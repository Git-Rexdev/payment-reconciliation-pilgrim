import { NextResponse, type NextRequest } from "next/server";

// Optimistic check only: no key cookie, go to sign-in. The real check is the
// API itself, which refuses a wrong key (and the pages then send you back here).
const SESSION_COOKIE = "recon_api_key";

export function proxy(request: NextRequest) {
  if (!request.cookies.has(SESSION_COOKIE)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  // Everything except sign-in, Next's own assets and the favicon.
  matcher: ["/((?!login|_next/static|_next/image|favicon.ico).*)"],
};
