# Payment reconciliation

Matches a month of store orders against gateway payments (Razorpay, Cashfree), settlements,
refunds, chargebacks, courier COD remittances and the bank statement, so finance can see at
any time what should have come in, what did, what is still on its way, and every exception.

See [BUILD_LOG.md](BUILD_LOG.md) for how it works and why it was built this way.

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
cp .env.example .env          # set DATABASE_URL, API_KEY and WEBHOOK_SECRET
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

## Dashboard

Sign in with the API key. It is kept in an httpOnly cookie, and only the dashboard's server sends it to the API.

| Page | What |
|---|---|
| Overview | Received vs expected, where the money went, the bank tie-out, exceptions by type, webhook health; pick the month |
| Exceptions | The prioritised list with filters (issue, severity, search) and the `exceptions.csv` download |
| Order (click any order id) | Every record about that order, each with its source file and line, and why it was flagged |
| Imports | Upload CSVs (type detected from columns), what's loaded, recent imports |
| Webhooks | Events stored, repeats, late arrivals, rejected requests, searchable event log |

## Deploy

**API (VPS):** point a DNS A record (e.g. `api.example.com`) at the VPS, then:

```bash
cd deploy
cp .env.example .env                           # fill in passwords, domain, keys, Vercel URL
docker compose --profile caddy up -d --build   # or without --profile if the host already runs Caddy
curl https://api.example.com/health            # {"status":"ok","db":"up",...}
```

**Dashboard (Vercel):** import the repo, set Root Directory to `frontend`, and set
`API_URL` to the API's HTTPS URL. Only the dashboard's server calls the API, so the browser never
needs to reach it and no CORS setting is involved.

Secrets live only in environment variables (`.env` files are git-ignored). Reviewers get the API key and the
webhook secret through the submission portal, never the repo.
