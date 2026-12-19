# Build log

> Draft: kept up to date as the build goes. Sections marked _TODO_ are filled in as each step lands.

## The problem, and who it's for

_TODO (step 6): in my own words._

## How the system works

_TODO (step 4): diagram of the parts and how data flows between them._

```
CSV upload ──► Parsers (paise + IST) ──► Postgres ◄── Gateway webhooks (HMAC-verified, de-duplicated)
                                            │
                                  Reconciliation engine
                                            │
                 Dashboard · exceptions.csv · Slack alerts
```

## Key decisions

| Decision | Options considered | Chosen, and why |
|---|---|---|
| Repo layout | One Next.js app with API routes; separate frontend and backend | Separate `frontend/` and `backend/`: a long-running API can process webhooks and retry Slack alerts in the background, which serverless functions can't do without a queue |
| Backend | Express, NestJS | NestJS 12 (ESM): modules map onto the domain (ingest, reconciliation, webhooks, alerts), and it's what I've shipped payment flows on |
| ORM / DB | Prisma 7, Drizzle; Postgres, MongoDB | Prisma 7.10.1 + PostgreSQL: relational data with joins and unique constraints (webhook de-duplication). Pinned the stable 7.10.1 because npm's `latest` tag pointed at an 8.0 release candidate |
| API hosting | Render free, Vercel functions, own VPS | Own VPS with Docker Compose + Caddy: always on, no cold starts. Render's free tier sleeps, and the webhook sender gives up after 10 s |
| Dashboard hosting | Vercel, VPS | Vercel: free, quick deploys, HTTPS by default |
| Third-party integration | Claude API, Gemini, Slack, Google Sheets, Razorpay test mode | Slack incoming webhook for real-time exception alerts: free, and it fixes the actual pain (problems surface weeks late). Razorpay test mode was rejected: the data's payment IDs don't exist in a test account |
| Money | Floats, decimals, integer paise | Integer paise everywhere: totals have to tie out to the rupee, and float rounding breaks that. Rupee strings are split on the decimal point, never multiplied as floats |
| Recognising uploads | By file name; by columns | By columns: next month's export can be called anything. An unrecognised file gets a message naming what it looks like and which columns are missing |
| Bad rows | Reject the whole file; reject the row | Reject only the row, with its line number and column; the rest of the file imports, and the import summary lists what was skipped |
| Re-imports | Append; replace by key | Replace by key (order id, payment id, refund id, dispute id, AWB, bank-line fingerprint). Settlement batches are replaced whole, since a gateway re-sends a batch as one unit |
| Foreign keys between source tables | Enforce; don't | Don't: the data has payments for orders that don't exist and refunds for payments outside the export. Those gaps are what we're looking for, so the database accepts them and the engine reports them |
| Access control | Open API; login system; API key | One API key (`Authorization: Bearer`), compared in constant time. Everything except `/health` (and, later, the HMAC-signed webhook endpoint) needs it |

## Cases handled

### When reading the files

| Case | How it's handled |
|---|---|
| Razorpay reports paise, Cashfree reports rupees | Each parser converts to paise; tests check both give identical values |
| Four timestamp styles: ISO with +05:30, Unix seconds (UTC), `DD-MM-YYYY HH:MM:SS` (IST), and three date-only formats | One parser per format, all producing exact instants or calendar dates |
| Razorpay's export covers November **in UTC**, so it misses payments from 00:00–05:30 IST on 1 Nov and includes some from 1 Dec | Timestamps are kept exact, so the engine can tell "outside the export window" from "missing" |
| Negative bank credits (payout batches where refunds and disputes exceeded payments) | Accepted as signed amounts |
| Bank lines with no transfer reference (salary, GST, ads, vendors) | The reference is taken from the narration only when it looks like one; other lines are kept but never matched |
| Lines missing from a bank statement | The running balance is checked line by line; a break is reported as a warning |
| A settlement batch split across two UTRs or dates | Reported as a warning |
| Duplicate rows inside one file | The first is kept, the rest are reported |
| Non-INR payments, unknown statuses, impossible dates (31/02) | The row is rejected with a clear message |
| AWBs with leading zeros (`049609133077`) | Kept as text |
| UTF-8 BOM, CRLF line endings, upper-case headers, thousands separators | Handled by the CSV reader and money parser |

_Reconciliation cases: TODO (step 2)._

## What didn't work, and where I corrected the AI

- `prisma init` (7.10.1) wrote its config as `prisma7.config.ts` and installed agent skill folders into the backend; renamed the config and removed the extras.
- npm 11 blocks dependency install scripts by default; approved Prisma's two (needed for the migration engine) in `package.json` so Docker builds behave the same.
- `npm install` does not move an existing devDependency to dependencies; the Prisma CLI must be a runtime dependency for `migrate deploy` in the container, so it was moved with `--save-prod`.

- A date test the AI wrote expected the wrong UTC time for Razorpay's first timestamp. The parser was right; the failing test led to checking the export window, which showed that the first row is a payment for an order that doesn't exist, timed just before the UTC window.

## What's missing or fragile, and what's next

_TODO._

## Running cost

| Item | Cost |
|---|---|
| Vercel (dashboard) | Free tier |
| VPS (API + Postgres) | Existing VPS, no extra cost |
| Slack incoming webhook | Free |
| **Total per month** | **₹0** extra |
