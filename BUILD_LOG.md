# Build log

> Draft: kept up to date as the build goes. Sections marked _TODO_ are filled in as each step lands.

## The problem, and who it's for

_TODO (step 6): in my own words._

## How the system works

```
CSV upload ──► Parsers (paise + IST) ──► Postgres ◄── Gateway webhooks (HMAC-verified, de-duplicated)
                                            │
                                  Reconciliation engine (pure function)
                                            │
                 Dashboard · exceptions.csv · Slack alerts
```

### Following the money

For one month (orders placed in that IST calendar month), the engine follows every order's money from the store to the gateway or courier, into a payout, and into the bank. Each rupee lands in exactly one bucket:

```
  Expected            prepaid orders the store marks paid + delivered COD orders
+ Extra collected     duplicate charges, overcharges, payments for orders that don't exist
− Never collected     orders marked paid whose payment failed, undercharges
− Fees + GST          deducted by the gateways
− Refunds             deducted from payouts
− Chargebacks         deducted from payouts
− Stuck               overdue: never paid out, payout missing from the bank, remitted short, COD not remitted
− In transit          still inside its normal window
= Received            credited in the bank statement
```

**Tie-out:** "received" is worked out twice, once from the per-order allocation and once from the bank lines matched to the month's payouts and remittances, and the two must agree to the paisa. For November 2026: expected ₹54,80,521.05, received ₹50,84,720.13 on both counts, in transit ₹1,85,327.35, stuck ₹97,170.83.

**Received means the bank says so.** A payment the gateway captured, or even one it says it paid out, counts as received only once a bank credit with that payout's UTR (or the courier's remittance reference) appears.

**In transit or a problem?** Money that hasn't arrived is "in transit" until its window passes, then it becomes an exception. Windows come from the data: Razorpay pays out 2 days after capture and Cashfree 1 day after (every November payout matched that exactly), plus 2 days' grace; payouts reach the bank the same day (+1 day's grace); couriers remit within 10 days of delivery. "Today" is the last date the files cover (9 Dec 2026), not the wall clock, so the same files always give the same answer.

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
| What "received" means | Gateway says captured; gateway says paid out; bank shows the credit | Only a bank credit, matched by UTR or remittance reference. The brief says not to treat money as received without evidence |
| "Now" for deciding what's overdue | Wall-clock time; last date in the files | Last date in the files: the same files always give the same answer, and next month's files work unchanged |
| Which month a payment belongs to | Its own timestamp; its order's | Its order's (IST). A payment at 00:30 IST on 1 Nov is November even though it's 31 Oct in UTC; payments with no order fall back to their own IST date |
| Duplicate charges already refunded | Flag all duplicates; flag only those still owed | Only those still owed: 4 of the 8 November duplicates were refunded, so they're resolved. They still show in the totals as extra collected, matched by the refund |
| Chargebacks | Ignore (they're explained deductions); list lost and open ones | List lost (money gone) and open (money held, and a response is due); a won dispute appears only if it was wrongly deducted |
| One engine for files and database | Separate code paths; one pure function | One pure function. The API feeds it from Postgres, the CLI from CSV files; on November both produce a byte-identical `exceptions.csv` |
| `exceptions.csv` encoding | UTF-8 with ₹; ASCII | ASCII ("Rs 1,234.50"): a script reading it with a default Windows encoding would otherwise fail on ₹ |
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

### Reconciling (November 2026: 53 exceptions)

| Issue type | Found | What it means |
|---|---|---|
| `SETTLEMENT_NOT_IN_BANK` | 1 (₹79,720.43) | Razorpay payout of 74 payments, settled 13 Nov, never credited |
| `SETTLEMENT_BANK_MISMATCH` | 1 (₹250.00) | Cashfree payout credited ₹250 short |
| `CAPTURED_NOT_SETTLED` | 7 | Captured, but in no payout weeks after the gateway's T+1/T+2 |
| `ORDER_PAID_PAYMENT_FAILED` | 5 | Store says paid; the only payment attempt failed |
| `DUPLICATE_PAYMENT` | 4 | Second capture on the same order, not refunded |
| `REFUND_FAILED` | 4 | Refund failed, while the store marks the order refunded |
| `COD_REMITTANCE_OVERDUE` | 10 | Delivered COD, no remittance 10+ days later |
| `COD_SHORT_REMITTANCE` | 5 | Courier remitted less than it collected |
| `AMOUNT_MISMATCH` | 5 | Captured less than the order total |
| `PAYMENT_WITHOUT_ORDER` | 6 | Captured and paid out for an order the store doesn't have |
| `CHARGEBACK_LOST` | 4 | Two already deducted, two still to be deducted |
| `DISPUTE_OPEN` | 1 | Money held back pending the dispute |

Also handled, and deliberately **not** flagged:

- **The 22 payments missing from the Razorpay export.** It covers November in UTC, so it misses 00:00–05:30 IST on 1 Nov. Their webhooks tie each payout line back to its order. Without webhooks, the same data shows 22 orders as unpaid and 22 payout lines as unexplained, and a test proves it.
- **9 December payments inside the same export** (00:00–05:30 IST on 1 Dec). They belong to December orders, so they're left out of November rather than reported as orphans.
- **4 duplicate charges already refunded.**
- **163 COD orders delivered from 30 Nov**, still inside the 10-day window on 9 Dec. A test checks the boundary: day 10 is in transit, day 11 is overdue.
- **60 zero-value replacement orders.**
- **A dispute won and never deducted.**
- **A customer's failed payment retried successfully** (normal checkout behaviour).
- **Negative payout credits** (refunds and disputes exceeding payments), matched like any other.
- **Unrelated bank lines** (salary, GST, ads, vendors): never matched, never flagged.

Implemented and tested, though November has none: a payout line differing from its payment, a payout including an unknown payment, unexplained deductions, a refund the gateway never deducted, export and webhook disagreeing, COD collected differing from the order total, COD remittance missing or short in the bank, a won dispute still deducted, and an unexplained bank credit.

## What didn't work, and where I corrected the AI

- `prisma init` (7.10.1) wrote its config as `prisma7.config.ts` and installed agent skill folders into the backend; renamed the config and removed the extras.
- npm 11 blocks dependency install scripts by default; approved Prisma's two (needed for the migration engine) in `package.json` so Docker builds behave the same.
- `npm install` does not move an existing devDependency to dependencies; the Prisma CLI must be a runtime dependency for `migrate deploy` in the container, so it was moved with `--save-prod`.

- A date test the AI wrote expected the wrong UTC time for Razorpay's first timestamp. The parser was right; the failing test led to checking the export window, which showed that the first row is a payment for an order that doesn't exist, timed just before the UTC window.

- The first `exceptions.csv` had ₹ in its explanations. Printing it in a Windows terminal failed on the character, which showed a grader's script could hit the same thing, so the CSV is now ASCII (with a test).

## What's missing or fragile, and what's next

_TODO._

## Running cost

| Item | Cost |
|---|---|
| Vercel (dashboard) | Free tier |
| VPS (API + Postgres) | Existing VPS, no extra cost |
| Slack incoming webhook | Free |
| **Total per month** | **₹0** extra |
