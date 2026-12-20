# Payment reconciliation

Matches a month of store orders against gateway payments (Razorpay, Cashfree), settlements,
refunds, chargebacks, courier COD remittances and the bank statement, so finance can see at
any time what should have come in, what did, what is still on its way, and every exception.

See [BUILD_LOG.md](BUILD_LOG.md) for how it works and why it was built this way.

## Trying it

1. Open the dashboard and sign in with the API key (given in the submission portal).
2. **Imports:** upload the month's CSV files, all at once or one by one. Each file's type is recognised from its columns, so the names don't matter.
3. **Overview:** what should have come in, what did, what's still on its way, and whether the bank ties out.
4. **Exceptions:** the prioritised list. Click an order id to see every record about it with the file and line it came from, or download `exceptions.csv`.
5. **Webhooks:** replay the gateway's events against the API with the webhook secret (see [Webhooks](#webhooks)). The Webhooks page shows them arrive, and the Alerts page what was posted to Slack.

## Layout

| Folder | What | Runs on |
|---|---|---|
| [`frontend/`](frontend) | Next.js 16 dashboard (App Router, Tailwind) | Vercel |
| [`backend/`](backend) | NestJS 12 API, Prisma 7, PostgreSQL | VPS (Docker) |
| [`deploy/`](deploy) | Docker Compose (Postgres + API) and Caddy for HTTPS | VPS |

## Local development

Requirements: Node 24, a PostgreSQL database.

```bash
# backend (http://localhost:4000)
cd backend
cp .env.example .env          # set DATABASE_URL, API_KEY and WEBHOOK_SECRET (SLACK_WEBHOOK_URL optional)
npm install
npx prisma migrate deploy     # create the tables
npm run seed -- ../02-payment-reconciliation/data   # load a folder of CSVs
npm run start:dev

# frontend (http://localhost:3000)
cd frontend
cp .env.example .env.local    # API_URL=http://localhost:4000
npm install
npm run dev
```

Open http://localhost:3000 and sign in with the API key.

Tests: `cd backend && npm test && npm run test:e2e`

Reconcile a folder of exports without a database (also how [`output/exceptions.csv`](output/exceptions.csv) is produced):

```bash
cd backend
npm run recon -- ../02-payment-reconciliation/data --out ../output/exceptions.csv
```

## API

Every endpoint except `/health` and the webhook receiver needs the API key: `Authorization: Bearer <API_KEY>` (or `X-API-Key`).
The webhook receiver instead checks the gateway's signature.

| Method | Path | What |
|---|---|---|
| GET | `/health` | 200 when the API and database are up, 503 when the database is down |
| POST | `/imports` | Upload CSVs (multipart, field `files`). Each file's type is detected from its columns |
| GET | `/imports` | Recent import batches |
| GET | `/imports/summary` | Rows loaded per source, with date ranges |
| GET | `/recon/periods` | Months that have orders |
| GET | `/recon/summary?period=2026-11` | Where the money went (expected → received), the bank tie-out, and exceptions by type |
| GET | `/recon/exceptions?period=&type=&severity=&q=` | The prioritised exception list, filterable |
| GET | `/recon/exceptions.csv?period=` | `exceptions.csv` in the brief's format |
| GET | `/recon/orders/:orderId` | Everything about one order (payments, refunds, payouts, bank credits, COD, webhooks), each row with its source file and line, plus its exceptions |
| POST | `/webhooks/payments` | Gateway events. No API key: `X-Signature` must be the hex HMAC-SHA256 of the raw body with `WEBHOOK_SECRET`. 200 for new and repeated events, 401 for a bad signature |
| GET | `/webhooks/summary` | Events stored, repeated deliveries, late arrivals, rejected requests |
| GET | `/webhooks/events?q=&type=&limit=` | Latest events; `q` is an order, payment, refund or event id |
| GET | `/webhooks/rejections` | Latest rejected requests (forged or malformed) |
| GET | `/alerts?limit=` | Latest Slack alerts with their delivery status, and whether Slack is set up |
| POST | `/alerts/test` | Queue a test message to check the Slack webhook |
| POST | `/alerts/:id/retry` | Queue a failed or unsent alert again |

```bash
curl -H "Authorization: Bearer $API_KEY" \
  -F files=@store_orders.csv -F files=@bank_statement.csv \
  https://api.example.com/imports
```

Re-uploading a file is safe: rows with the same key (order id, payment id, settlement batch, AWB, bank line) replace the earlier copy.

### Webhooks

Replay the month's gateway events with the challenge's emitter, using the same secret as the API's `WEBHOOK_SECRET`:

```bash
python3 webhook_emitter.py --url https://api.example.com/webhooks/payments --secret "$WEBHOOK_SECRET"
curl -H "Authorization: Bearer $API_KEY" https://api.example.com/webhooks/summary
```

Expect every event stored once, the repeats counted but not applied, and one forged event rejected.
Locally, use `http://localhost:4000/webhooks/payments`.

### Slack alerts

The API posts to a Slack channel when:

- **a month's exceptions change**: new ones (with the most urgent listed and linked to the dashboard), and alerted ones that newer data has cleared. Checked 1 s after an import, 30 s after a burst of webhooks goes quiet (at most every 10 minutes during a steady stream), and at startup;
- **webhook requests are turned away** (forged or malformed), grouped per burst.

Each exception is reported once. Alerts are saved in the database first, then sent; if Slack is down or rate-limiting, they're retried with a growing delay for about an hour, and the dashboard's Alerts page shows each one's status.

To set it up, create a Slack app with an incoming webhook (https://api.slack.com/messaging/webhooks), put its URL in `SLACK_WEBHOOK_URL`, and set `DASHBOARD_URL` so messages link to the dashboard. Then send a test message from the Alerts page, or:

```bash
curl -X POST -H "Authorization: Bearer $API_KEY" https://api.example.com/alerts/test
```

Without `SLACK_WEBHOOK_URL`, alerts are still recorded and shown on the dashboard, marked "not sent".

## Dashboard

Sign in with the API key. It is kept in an httpOnly cookie, and only the dashboard's server sends it to the API.

| Page | What |
|---|---|
| Overview | Received vs expected, where the money went, the bank tie-out, exceptions by type, webhook health; pick the month |
| Exceptions | The prioritised list with filters (issue, severity, search) and the `exceptions.csv` download |
| Order (click any order id) | Every record about that order, each with its source file and line, and why it was flagged |
| Imports | Upload CSVs (type detected from columns), what's loaded, recent imports |
| Webhooks | Events stored, repeats, late arrivals, rejected requests, searchable event log |
| Alerts | Slack alerts with their delivery status, a test message, and a retry for failed ones |

## Deploy

**API (VPS):** point a DNS A record (e.g. `api.example.com`) at the VPS, then:

```bash
cd deploy
cp .env.example .env                           # fill in passwords, domain, keys, Vercel URL, Slack webhook URL
docker compose --profile caddy up -d --build   # or without --profile if the host already runs Caddy
curl https://api.example.com/health            # {"status":"ok","db":"up",...}
```

If the VPS already runs Caddy for other apps, leave out `--profile caddy`, set `API_HOST_PORT` in `.env` to a free
loopback port, and add the site block from the bottom of [deploy/Caddyfile](deploy/Caddyfile) to the host's Caddyfile.

**Dashboard (Vercel):** import the repo, set Root Directory to `frontend`, and set
`API_URL` to the API's HTTPS URL. Only the dashboard's server calls the API, so the browser never
needs to reach it and no CORS setting is involved.

Secrets live only in environment variables (`.env` files are git-ignored): the API key, the webhook secret and
the Slack webhook URL. Reviewers get the API key and the webhook secret through the submission portal, never the repo.

**Starting over with an empty database** (for example before a demo or a different month's files): this empties
every table but keeps the migration history, so the schema stays as it is.

```bash
cd deploy
docker compose stop backend
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' <<'SQL'
TRUNCATE "ImportBatch", "ImportFile", "Order", "Payment", "Refund", "Dispute",
         "SettlementLine", "CodRemittance", "BankTransaction",
         "WebhookEvent", "WebhookRejection", "Alert", "AlertedException"
  RESTART IDENTITY CASCADE;
SQL
docker compose start backend
```

The backend is stopped first because it caches reconciliation results in memory, keyed by the highest import and
webhook ids, and `RESTART IDENTITY` makes those ids start again from 1. Restarting clears the cache. Since the alert
tables are emptied too, the next upload posts its exceptions to Slack as new. Don't use `docker compose down -v` for
this: it would also delete Caddy's certificate volumes.
