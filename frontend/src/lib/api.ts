// Base URL of the NestJS API. NEXT_PUBLIC_ variables are inlined into the
// browser bundle at build time, so set this in Vercel before building.
export const API_URL = (
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000"
).replace(/\/$/, "");
