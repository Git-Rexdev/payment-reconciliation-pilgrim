# Build log

## The problem, and who it's for

The brand's money comes in three ways: two payment gateways that pay out a day or two later in batches, net of their fees, GST, refunds and chargebacks; and couriers that hand over cash-on-delivery money a week or more later, sometimes short. Finance has to show that every order was paid, every rupee reached the bank and every refund reached the customer. Today that's a month-end spreadsheet exercise, so a payout that never arrived or a customer charged twice is found weeks late, or never.

I designed for the person in finance who closes the month. They aren't an engineer and shouldn't have to trust a black box, so the system:

- gives one set of totals that ties out to the paisa (expected = received + in transit + explained exceptions), where "received" means the bank statement shows it;
- lists what's wrong in priority order, money at risk first, each with one plain sentence and the file and line that prove it;
- tells them as soon as something changes (gateway webhooks as they happen, Slack alerts), instead of at month end;
- works on next month's files without anyone touching the code.

## How the system works

```
 Finance ──browser──► Dashboard (Next.js on Vercel; keeps the API key on its server)
                          │ HTTPS + API key
                          ▼
 CSV exports ──upload──► API (NestJS on a VPS, behind Caddy) ◄── Gateway webhooks
                          │ parse: paise, IST                 │ verify HMAC, store once
                          ▼                                   ▼
                        PostgreSQL: source rows (with file and line), webhook events, alert outbox
                          │
                        Reconciliation engine (one pure function; the CLI runs it on a folder too)
                          │
          ┌───────────────┼────────────────────────┐
   summary, exceptions,   exceptions.csv       Slack alerts (outbox → incoming webhook, retried)
   order trails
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

### Webhooks

`POST /webhooks/payments` does four things, in this order, and nothing else:

1. **Check the signature** (HMAC-SHA256 of the raw bytes with `WEBHOOK_SECRET`, compared in constant time). Until it passes, nothing in the request is trusted: a forged event gets 401, and only its claimed id and a hash of its body are logged.
2. **Parse the bytes that were signed**, not the framework's re-parsed copy. The `X-Event-Id` header isn't covered by the signature, so the id comes from the body, and a header that disagrees is rejected.
3. **Store the event once.** The id is unique, and so is a hash of the event's content (type, time, data), so a repeat is caught whether it carries the same id or a new one. A repeat gets 200 and only increments a counter, so the gateway stops retrying.
4. **Answer 200.** Nothing is computed during the request, so the gateway gets its answer straight away.

Events are never applied on arrival. The engine reads the stored set and works out each payment's final state from it: a capture is final (a failed payment can be captured late, a captured one can't fail), and otherwise the latest event by its own timestamp wins. That depends only on which events exist, not on the order or the number of times they arrived.

The webhooks are what tie 22 early-1-November payouts to their orders (the Razorpay export misses those payments), and they show captures the same day, before any month-end file.

### Slack alerts

Finance shouldn't have to open the dashboard to learn something went wrong, so the API posts to Slack when a month's exception list changes and when a webhook is turned away.

- **What changed, not what exists.** After an import, after a burst of webhooks, and at startup, the API reconciles each month and compares the exceptions with the ones already alerted (kept in a table, by the exception's stable id). New ones are posted, the most urgent ten with their explanation and links to the order pages. Alerted ones that have disappeared are posted as cleared, because newer data explained them. This matters on the November data: the files alone show 97 exceptions, and the webhooks then clear 44 of them (the 22 payments missing from the Razorpay export, and their 22 payout lines), so Slack says "97 new", then "44 cleared, 53 still open", and never shows a stale picture.
- **Wait for webhooks to settle.** Events arrive in bursts and out of order; a check in the middle of a burst could raise an exception whose explaining event is a few seconds away. The check runs 30 s after the last new event (and at least every 10 minutes during a steady stream). On the November replay that is one check, 30 s after the emitter finishes.
- **Never in the request path.** The check and the sending happen in the background, so a slow or broken Slack can't hold up an import or a webhook. An alert is first written to the `Alert` table (an outbox), in the same transaction that records which exceptions or rejections it reports, so nothing is reported twice or lost if Slack is down. A sender posts due alerts oldest first, one a second (Slack's limit).
- **Retries.** A 5xx, a timeout (10 s) or a 429 is tried again after 30 s, 1, 2, 4… minutes, up to an hour in all, and never sooner than Slack's `Retry-After`. Any other 4xx (revoked webhook, archived channel, bad payload) can't be fixed by retrying, so the alert is marked failed at once, with Slack's answer, and can be retried from the dashboard once the URL is fixed.

### Dashboard

A Next.js app with six pages: an overview (received against expected, where the money went, the bank tie-out, exceptions by type, webhook health), the exception list with filters and the CSV download, an order page, imports, webhooks, and Slack alerts with their delivery status. The order page is where "why does the system think so" gets answered: every record about the order (store row, payment attempts, refunds, disputes, payout lines, the payout's bank credit, COD remittance, webhook events) with the file and line it came from, next to the exception's explanation. For example, PG101533's payment is in no export, but its webhook and payout line are there, and the payout's bank credit matches to the paisa.

## Assumptions where the brief is silent

- **A month is the orders placed in it** (IST calendar month). Money for them that arrives the following month still counts towards that month.
- **What's expected:** prepaid orders the store marks paid, plus COD orders that were delivered. An undelivered COD order owes nothing, and neither do zero-value replacement orders.
- **"Today" is the last date the files cover**, not the clock, so the same files give the same answer next week.
- **Normal timings come from the data:** every November payout matched Razorpay paying out 2 days after capture and Cashfree 1 day after, and couriers remitted within 10 days of delivery. On top of that: 2 days' grace for payouts and 1 for the bank. Each is one constant in `backend/src/recon/rules.ts`.
- **A refund reached the customer** when the gateway marks it processed and deducts it from a payout. The customer's bank isn't visible, so a processed refund that's never deducted is flagged for checking.
- **A duplicate charge that was refunded is resolved**, not an exception; it still shows in the totals.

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
| Access control | Open API; login system; API key | One API key (`Authorization: Bearer`), compared in constant time. Everything except `/health` and the webhook receiver needs it; the receiver checks the gateway's signature instead |
| Dashboard sign-in | Browser keeps the API key and calls the API; user accounts; the dashboard's server holds the key | The server holds it: you sign in with the API key, it's checked against the API, then kept in an httpOnly cookie that page scripts can't read. Pages fetch on the server, so the key never reaches browser JavaScript and the API needs no CORS. User accounts would be the next step for a real team |
| Dashboard rendering | Client-side fetching; server components | Server components, each page's data streaming in behind a loading placeholder (Next.js Cache Components). Filters are plain GET forms, so links to a filtered list can be shared |
| Showing where the money went | Waterfall chart; table; one bar per bucket | One row per bucket in waterfall order, each with its figure and a bar for its share. Exact rupees matter more than shape here, and every number is readable without hovering. Received is the one accent colour; stuck money is the one warning colour, with a label |
| Webhook receiver | `@nestjs/webhooks`; written by hand | By hand: a signature check of a dozen lines and a receive method of about 70. Nest's package has no scheme for a plain hex HMAC in `X-Signature` (I'd have written that part anyway), needs `@nestjs/outbox` with a Postgres store for de-duplication, and doesn't handle ordering. Verification is the part being assessed, so it should be code I can explain line by line |
| De-duplicating webhooks | Event id only; id or content | Either: the unique event id, or a unique hash of type + time + data. A gateway re-sending an event under a new id (or the emitter run with another `--seed`) is still one event |
| Out-of-order webhooks | Update a payment's state on arrival; keep every event and decide at reconciliation time | Keep every event; the engine derives each payment's final state from all of them, ordered by event time. Arrival order can't change the answer, and a mistaken rule can be fixed without losing data |
| Genuine but unusable webhooks (unknown type, missing field) | 4xx; store and acknowledge | Store with the error, answer 200, and leave it out of reconciliation. A 4xx would be retried for ever, and the event is kept for a human to look at |
| Replay window on webhooks | Reject events older than a few minutes; don't | Don't: the body's `created_at` is when the payment happened, not when the request was sent, and the emitter replays a whole month. A replayed genuine request is harmless anyway: it's a repeat, so only a counter moves |
| What to alert on | Every exception; a daily digest; changes to the exception list | Changes: one message per month whenever its list changes, with new and cleared exceptions. Each exception is reported once, and the channel never says something the dashboard no longer does |
| When to check for changes | After every webhook; on a timer; after imports and once webhooks settle | After an import (1 s), 30 s after the last new webhook (at most 10 minutes apart during a steady stream), and at startup. Checking after each of 3,600 events would re-run reconciliation thousands of times and catch out-of-order events half-way |
| Delivering to Slack | Post during the request; `@nestjs/outbox`; an outbox table and sender written by hand | An `Alert` table and a sender of about 100 lines. `@nestjs/outbox` supports Prisma transactions, but keeps its own schema outside Prisma Migrate (another deploy step), and its docs don't mention honouring Slack's `Retry-After`. The dashboard also needs each alert's status and last error, which my table has anyway |
| Delivery guarantee | At most once; at least once | At least once: an alert is claimed before it's posted (so two senders can't both post it), and if the process dies after Slack accepted it but before it's marked sent, it's posted again after 70 s. A repeated Slack message is better than a lost one |
| Slack not configured | Refuse to start; skip alerts; record them as not sent | Record them as not sent: the API runs without Slack (locally, in tests), and the dashboard still shows what would have been posted |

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

### Webhook delivery (`webhook_emitter.py` against the API)

| Case | How it's handled | Result on the November replay |
|---|---|---|
| Forged event (`evt_forged_000001`, signed with another secret) | 401, logged as a rejection, never stored | Rejected; reconciliation unaffected |
| Same event delivered twice | Unique event id: 200, counted, not applied again | 120 repeats counted, 3,619 events stored (one per line of `webhook_events.jsonl`) |
| Same event under a new id (emitter re-run with `--seed 8`) | Unique content hash | All 3,739 genuine requests recognised as repeats; still 3,619 events |
| Events out of order | Final state derived from all events by event time | 229 arrived out of order (the fewest that must be moved to restore order); same result |
| Body changed after signing, or JSON re-formatted | The signature is checked on the exact bytes | 401 (unit tests) |
| `X-Event-Id` header different from the body's id | 400; the header isn't signed | Tested |
| A capture after a failure, or a "failed" after a capture | A capture is final; otherwise the latest event wins | Tested both ways round |

After the replay the database gives the same answer as the files: 53 exceptions, tied out to the paisa, and `/recon/exceptions.csv` is byte-identical to `output/exceptions.csv`. A test shuffles the real events and repeats every 30th; the exceptions are unchanged.

### Slack alerts (API against a fake Slack server)

A small local server stood in for Slack, answering with scripted failures, and checked every message against Slack's limits (50 blocks, 3,000 characters a section, 150 a header).

| Case | Result |
|---|---|
| Slack answers 503, then 429 with `Retry-After` | Test message retried after 30 s, then 60 s; posted on the third try |
| November files uploaded (no webhooks yet) | One message: 97 new exceptions, the 10 most urgent listed |
| The same files uploaded again, and the API restarted | No message: nothing changed |
| `webhook_emitter.py` replay | One message for the forged event; one 30 s after the replay ended: 44 exceptions cleared, 53 still open |
| Slack answers 404 (webhook revoked) | Marked failed at once with Slack's answer; "Try again" on the dashboard posted it |
| Retrying a sent alert, or one that doesn't exist | 409 and 404 |
| Exception data with `<`, `&` or a claimed event id like `<!channel>` | Escaped, so it can't add links or mentions (unit test) |

### A different month

To rehearse the interview's new files, I shifted every date in the November files (all seven date formats, and the webhook log) and ran the CLI on the copies. Back 61 days to September, which also has 30 days: the same 53 exceptions, row for row, tied out to the paisa, with "today" on 9 Oct. Forward 30 days to December, which has 31: tied out, with "today" in 2027. It shows 18 more rows, for 9 payments the shift moves onto 31 December whose orders the shifted store file doesn't contain (unknown order, and never paid out). That's right for that data: a real December export would include those orders.

Implemented and tested, though November has none: a payout line differing from its payment, a payout including an unknown payment, unexplained deductions, a refund the gateway never deducted, export and webhook disagreeing, COD collected differing from the order total, COD remittance missing or short in the bank, a won dispute still deducted, and an unexplained bank credit.

## What didn't work, and where I corrected the AI

- `prisma init` (7.10.1) wrote its config as `prisma7.config.ts` and installed agent skill folders into the backend; renamed the config and removed the extras.
- npm 11 blocks dependency install scripts by default; approved Prisma's two (needed for the migration engine) in `package.json` so Docker builds behave the same.
- `npm install` does not move an existing devDependency to dependencies; the Prisma CLI must be a runtime dependency for `migrate deploy` in the container, so it was moved with `--save-prod`.

- A date test the AI wrote expected the wrong UTC time for Razorpay's first timestamp. The parser was right; the failing test led to checking the export window, which showed that the first row is a payment for an order that doesn't exist, timed just before the UTC window.

- The first `exceptions.csv` had ₹ in its explanations. Printing it in a Windows terminal failed on the character, which showed a grader's script could hit the same thing, so the CSV is now ASCII (with a test).

- The first full webhook replay ran at one event every 2 seconds. The API listened on `0.0.0.0` (IPv4 only), and on Windows `localhost` tries IPv6 first and waits about 2 s before falling back. Listening without a host (IPv6 and IPv4) took it to 3,740 requests in 90 s.
- My first "arrived out of order" count said 287 of the first 300 events. The emitter had delivered one repeat of a 30 Nov event early, and the count flagged every event after it. It now counts the fewest events that must be moved to restore time order (a longest-increasing-subsequence calculation), which gives 1 in that case.
- The first dashboard build failed: with Cache Components, anything that reads the request (here, the nav bar's "current page" highlight reading the URL) must sit inside a `<Suspense>` boundary. The highlight is now its own small component, with the plain links as its fallback.
- `prisma migrate dev` failed against the local Prisma Postgres server (P3005, "schema not empty"), because that server uses the same database as its shadow copy. The migration was generated with `prisma migrate diff` from the old and new schema instead, and checked with `migrate deploy` on an empty database.
- The first version of the alerts only reported new exceptions. Uploading November's files before replaying its webhooks posted "97 new exceptions", and the 44 that the webhooks then explained were never retracted, so Slack would have kept saying the store had 97 problems while the dashboard said 53. Alerts now report cleared exceptions as well.
- A startup check failed with "Unable to start a transaction in the given time" while an import was running: Prisma waits 2 s for a free database connection by default, and the local Prisma Postgres server serves one connection at a time. Alert transactions now wait up to 10 s, and a failed check is tried again a minute later rather than waiting for the next trigger.

## What's missing or fragile, and what's next

- **Rejected webhooks are logged without a limit.** Someone flooding the endpoint with bad signatures fills the rejections table. Next: rate-limit the route in Caddy.
- **Rotating the webhook secret** means changing `WEBHOOK_SECRET` and restarting, with a short gap where the old and new secrets don't both work. Next: accept a list of secrets during the change-over.
- **The dashboard re-runs reconciliation** (about 1 s) after every new webhook. That's fine at this volume; with many events per minute it should re-run on a timer instead.
- **A Slack message can be posted twice** if the API dies between Slack accepting it and the database recording that (at-least-once delivery). Slack's incoming webhooks have no idempotency key to prevent it.
- **The seed script and the API are separate processes.** While the script is importing, a check in the running API (triggered by a webhook) could see half the files. The API holds off its own checks during its own imports, but not the script's. Next: record running imports in the database.
- **Every change goes to one channel.** Next: route high-severity exceptions to a channel that pages someone, and the rest to a daily summary.
- **Exceptions have no workflow.** Finance can't mark one as being handled, assign it or add a note; the list is worked out from the data each time. Next: a status per exception, keyed by its id, which already stays the same across runs (the Slack alerts rely on that).
- **One shared API key.** There are no user accounts, roles or record of who uploaded what. Next: sign-in per person and an audit trail on imports.
- **The timing rules are constants.** If a gateway moved from paying out in 2 days to 3, its payments would show as never paid out until the constant changed. Next: measure each gateway's delay from the month's own payouts, and flag a change.
- **Bank references are read from the narration** (`NEFT/<UTR>/...`). A bank that writes narrations differently needs a new pattern. Until then its payouts show as missing from the bank, so the problem is loud, not silent.
- **Uploads pass through Vercel**, which accepts up to 4.5 MB per request (November's nine files are 1.4 MB). A bigger month has to be uploaded in parts, or sent to the API directly.
- **No automated frontend tests.** The dashboard was checked by driving it in headless Chrome: sign-in, upload, filters, the CSV download, and the alerts page's test and retry.

## Running cost

| Item | Cost |
|---|---|
| Vercel (dashboard) | Free tier |
| VPS (API + Postgres) | Existing VPS, no extra cost |
| Slack incoming webhook | Free |
| Per reconciliation run | Nothing: it runs inside the API (about 1 s for a month), with no paid API calls |
| **Total per month** | **₹0** extra |
