# Darknode API

Accounts, licensing and telemetry for darknode.ai. Runs on Node 18+ with [Hono](https://hono.dev).

```bash
npm install
npm test
npm start          # listens on PORT (default 3000)
```

## Endpoints

| Method and path | Auth | What it does |
| --- | --- | --- |
| `POST /v1/auth/signup` `{email, name?}` | none | Creates an account and returns an API key **once** |
| `POST /v1/auth/login` `{email}` | none | Emails a 6-digit sign-in code. Never returns a key; the reply is the same whether or not the account exists |
| `POST /v1/auth/login/verify` `{email, code}` | none | Exchanges a valid code for a new key; the old key stops working |
| `POST /v1/auth/keys/rotate` | key | Issues a new key; the old key stops working |
| `GET /v1/auth/me` | key | Account profile and usage |
| `POST /v1/license/verify` | key | Tier and limits for a key |
| `POST /v1/license/usage` `{requests, tokens}` | key | Adds bounded, non-negative usage |
| `GET /v1/license/tiers` | none | Public tier list |
| `POST /v1/telemetry` `{event, props?}` | key | Records a small, validated event |
| `GET /v1/releases/latest[/:product]` | none | Latest release info |
| `GET /v1/health` | none | Health check |

Send the key in the `X-API-Key` header (or `Authorization: Bearer <key>`). `license/verify` and `license/usage` also accept `{apiKey}` in the body for older clients.

## Security model

- API keys are random 192-bit values. Only their SHA-256 hash is stored; a key is shown once, at creation, sign-in or rotation.
- Sign-in uses a one-time 6-digit code sent by email: valid for 10 minutes, 5 attempts, single use, bound to the email.
- Auth endpoints are rate limited per client IP (10 requests per 15 minutes by default).
- CORS allows only Darknode's own sites; request bodies are capped at 16 KB; errors never include stack traces.
- Data files are written atomically. Files from the old format (plaintext keys) are migrated to hashes automatically on first start.

## Configuration

| Variable | Purpose |
| --- | --- |
| `AUTH_DB`, `TELEMETRY_DB` | Data file paths (default `data/users.json`, `data/telemetry.json`) |
| `MAIL_WEBHOOK_URL`, `MAIL_WEBHOOK_TOKEN` | Where sign-in emails are sent: a JSON `POST` of `{to, subject, text}`. Without it, `/login` answers 503 |
| `CODE_SECRET` | Secret for hashing sign-in codes. Set it in production so pending codes survive restarts |
| `ALLOWED_ORIGINS` | Comma-separated browser origins allowed by CORS (default `https://darknode.ai,https://www.darknode.ai`) |
| `TIER_MODELS` | JSON overriding each tier's model list, e.g. `{"pro":["model-a"]}` |
| `AUTH_RATE_MAX`, `LICENSE_RATE_MAX`, `TELEMETRY_RATE_MAX` | Rate-limit ceilings |
| `DEV_LOG_CODES=1` | Development only: print sign-in codes to the log instead of emailing them |

## Known limits

- The user store is a JSON file on one Fly volume. Move to a real database before running more than one machine.
- Rate limits are in memory, per machine.
- Usage is reported by clients (bounded and non-negative). Billing-grade limits must be enforced where cloud requests are served.
