# Paywall (server-side)

Access codes, sessions and AI calls are verified on the server. Nothing secret is in the page.

## Setup (Vercel → Project → Settings → Environment Variables, or Netlify → Site configuration → Environment variables)

| Variable | Required | What it is |
|---|---|---|
| `NODAL_AUTH_SECRET` | yes | Long random string (e.g. `openssl rand -hex 32`). Signs codes and session cookies. Changing it invalidates every code and session. |
| `ANTHROPIC_API_KEY` | for AI | Your operator key. Never sent to browsers. |
| `REVOKED_CODES` | no | Comma-separated codes to reject (e.g. a refunded subscriber). |
| `DEMO_AI` | no | `true` lets demo sessions use AI on your key. Off by default. |
| `AI_MODEL` | no | Model id. Default `claude-sonnet-4-6`. |

Redeploy after changing env vars.

## Issuing a code

```
NODAL_AUTH_SECRET=<same value as production> node scripts/make-code.js jane@example.com premium 31
```

Output looks like `NODAL-P270120-7K3F9QX2MAHD`. It only works with that email and stops working after the date in the code. Email it to the subscriber. For a renewal, issue a new code.

## How it works

- `POST /api/login` checks email + code and sets a signed `HttpOnly` cookie (7 days, or until the code expires).
- `GET /api/session` returns `{email, tier, demo}` for the page to display.
- `POST /api/logout` clears the cookie.
- `POST /api/ai` proxies to Anthropic. Needs a session; Premium-only panels (`PREMIUM_AI_FEATURES` in `lib/auth.js`) need a Premium session. The model is pinned and `max_tokens` capped server-side.
- Demo buttons get a 3-day server-issued session (no AI unless `DEMO_AI=true`).

## Limits

- Premium page content is still in the static HTML, so it can be read with devtools. The AI features are what is actually protected.
- No rate limiting: a logged-in user could call `/api/ai` repeatedly. Watch usage in the Anthropic console.
- Opening the HTML file directly (file://) or with a plain static server has no `/api` and login will fail. Use `vercel dev` or `netlify dev` locally.
