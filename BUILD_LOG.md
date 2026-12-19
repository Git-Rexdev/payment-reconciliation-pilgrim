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
| Money | Floats, decimals, integer paise | Integer paise everywhere: totals have to tie out to the rupee, and float rounding breaks that |

## Cases handled

_TODO (step 2)._

## What didn't work, and where I corrected the AI

- `prisma init` (7.10.1) wrote its config as `prisma7.config.ts` and installed agent skill folders into the backend; renamed the config and removed the extras.
- npm 11 blocks dependency install scripts by default; approved Prisma's two (needed for the migration engine) in `package.json` so Docker builds behave the same.
- `npm install` does not move an existing devDependency to dependencies; the Prisma CLI must be a runtime dependency for `migrate deploy` in the container, so it was moved with `--save-prod`.

## What's missing or fragile, and what's next

_TODO._

## Running cost

| Item | Cost |
|---|---|
| Vercel (dashboard) | Free tier |
| VPS (API + Postgres) | Existing VPS, no extra cost |
| Slack incoming webhook | Free |
| **Total per month** | **₹0** extra |
