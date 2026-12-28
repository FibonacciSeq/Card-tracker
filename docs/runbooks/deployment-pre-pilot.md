# Deployment and pre-pilot runbook

This runbook covers a production-like platform deployment and the gates before
the first vendor pilot. It does not cover the frozen legacy desktop app; see
[`legacy-sqlserver.md`](legacy-sqlserver.md) for that.

## 1. Prepare artifacts and configuration

- Build the admin app with `cd admin && npm run build`. Confirm no `.map`
  files are in `dist/` and that the static host serves `admin/public/_headers`
  (or equivalent CSP/security headers). Add the API origin to `connect-src`
  when it is cross-origin.
- Build/export the mobile web preview with `cd mobile && npm run export:web`.
  Native builds use EAS or the Expo toolchain.

### Vercel frontends, existing API host (no domain)

This is the minimal-change topology: the FastAPI + PostgreSQL + three-worker
Compose stack and Caddy stay on the existing host; only the two static UIs move
to Vercel as separate projects under team `shelfbound1`. No custom domain is
required — Vercel provides free `*.vercel.app` URLs. Because browsers block
HTTP calls from an HTTPS page (mixed content), the local API at
`http://127.0.0.1:8000` is exposed over HTTPS with a Cloudflare quick tunnel:

```bash
cloudflared tunnel --url http://127.0.0.1:8000
# https://<random>.trycloudflare.com  ->  API_URL
```

| Vercel project | Vercel Root Directory | Vercel config | Build / Output |
| --- | --- | --- | --- |
| `cardtracker-admin` | `.` (repo root) | root `vercel.json` | `npm --prefix admin install`, `npm --prefix admin run build`, `admin/dist` |
| `cardtracker-app` | `mobile` | `mobile/vercel.json` | `npm install`, `expo export -p web`, `dist` |

- Both projects are connected to GitHub `FibonacciSeq/Card-tracker` (production
  branch `main`), so every push auto-deploys both UIs. Only these two projects
  should exist under `shelfbound1` — importing the repo as a third project with
  the default root directory produces a duplicate admin-only deployment.
- The admin project's build imports `../../../contracts/schema`. Deploying from
  the repo root keeps `contracts/schema.d.ts` in the build context as the single
  source of truth; root `.vercelignore` excludes `node_modules`, `.venv`, and
  local databases but must **not** ignore `mobile` — otherwise Git builds of
  `cardtracker-app` have no source files. `mobile/vercel.json` sets an explicit
  `installCommand: npm install` because Git builds with the `Other` framework
  preset otherwise skip dependency installation.
- Root `vercel.json` and `mobile/vercel.json` rewrite all paths to their SPA
  entry (`/index.html` and `/`), so deep links such as `/shop/<slug>`,
  `/shop/<slug>/card/<stock-id>`, and `/want-list` survive a refresh.
- Both frontends call `API_URL/v1/...` directly (no `/v1` proxy rewrites on
  Vercel). Native builds use the same API origin. The development API currently
  uses `CARDTRACKER_CORS_ORIGINS=*`, which allows the `*.vercel.app` origins
  with Bearer tokens (no `allow_credentials` needed).
- Vercel ignores `admin/public/_headers`, so the headers are ported to root
  `vercel.json`. Replace the `connect-src` origin in root `vercel.json` and
  `mobile/vercel.json` with the current tunnel URL, and set these build-time
  environment variables (Production) before deploying:
  - `cardtracker-admin`: `VITE_API_BASE_URL=<API_URL>`,
    `VITE_PUBLIC_APP_BASE_URL=https://cardtracker-app.vercel.app`, optional
    `VITE_APP_STORE_URL` and `VITE_PLAY_STORE_URL`.
  - `cardtracker-app`: `EXPO_PUBLIC_API_BASE_URL=<API_URL>`,
    `EXPO_PUBLIC_APP_BASE_URL=https://cardtracker-app.vercel.app`. Set the same
    values in EAS for production native builds so QR codes, app links, and API
    calls do not fall back to `localhost` / `app.cardtracker.local`.
- Normal deployment is a Git push to `main` (both projects auto-deploy). For a
  one-off CLI deploy without pushing, run `vercel --prod --yes` from the repo
  root for admin, and from `mobile/` for the customer app.
- **Tunnel caveat:** a free `trycloudflare.com` URL changes whenever the tunnel
  restarts. When that happens, update `connect-src` in both `vercel.json` files,
  override `VITE_API_BASE_URL` / `EXPO_PUBLIC_API_BASE_URL` in Vercel, and
  redeploy both projects. If the Vercel Toolbar / Live Feedback is enabled,
  disable it on these two projects (its injected scripts conflict with the
  strict `script-src 'self'`).
- For a real pilot, replace the tunnel with a domain-backed HTTPS API, set
  `CARDTRACKER_ENVIRONMENT=production`, explicit
  `CARDTRACKER_CORS_ORIGINS`, `CARDTRACKER_PUBLIC_API_URL`,
  `CARDTRACKER_PUBLIC_APP_URL`, `CARDTRACKER_AUTO_CREATE_TABLES=false`, strong
  distinct signing secrets, real SMTP/push credentials, and canonical app
  domain + platform association files (`cardtracker://` stays as fallback).
- Run `make contracts-check` in the release commit. Generated contract drift
  means the API schema and client types are out of sync.
- Configure secrets from `.env.example` and the component READMEs. Never commit
  real secrets. Confirm the JWT and OTP signing keys are distinct and strong
  outside development.
- Configure production SMTP and push-provider credentials. Decide who owns
  delivery incidents.
- The admin login page offers **Create shop account** (self-service shop + owner
  signup via `POST /v1/staff/auth/signup/request` followed by
  `POST /v1/staff/auth/signup/verify`, returning a token that signs the new
  owner straight in) and **Forgot password?** (shop-scoped email reset via
  `POST /v1/staff/auth/password/reset/request` and `/verify`). Both flows use
  six-digit email codes scoped to the shop slug, mirroring customer auth. Staff
  accounts for an existing shop are still created by that shop's owner on the
  Team page. Signup is gated by `CARDTRACKER_ALLOW_PUBLIC_SIGNUP` (default
  `true`), validates that the email domain is deliverable, and is rate-limited
  per IP by `CARDTRACKER_SIGNUP_RATE_LIMIT` /
  `CARDTRACKER_SIGNUP_RATE_WINDOW_SECONDS` (default 5 per hour). Disable public
  signup once the intended shops are onboarded if you do not want open tenant
  creation.

## 2. Database

- Use PostgreSQL in production. SQLite is only for development and tests.
- Run Alembic migrations as the schema owner: `cd backend && alembic upgrade
  head`.
- Run the API and workers as the separate non-owner/non-superuser application
  role used by Compose. Confirm RLS is enabled and forced on all tenant tables.
- Verify the migration round trip on a copy of the database, including
  `0024_cancellation_policy` and the notification policies.
- Apply migrations before pushing code that needs them: a push to `main` deploys
  the API at once. `0027_keep_stock_movements` and `0028_rate_limits` work with the previous API
  version. Production was moved from `0025` to `0028` on 2026-12-27, and to `0029` on
  2026-12-28.
  `0029_hold_time_starts_on_confirm` works with the previous API version too, but once
  the new version runs, going back to the previous one needs `alembic downgrade` first.
- A backup from the hosted database carries vendor-only `pg_attver` column settings.
  To restore into plain PostgreSQL, drop the empty `public` schema, then filter the
  lines matching `SET (pg_attver=` out of the `pg_restore -f -` output.
- Confirm a backup exists and a restore has been tested. Record where backups
  live, how to request one, and who can restore.

## 3. Automated gates

Run in the release commit:

```bash
pre-commit run --all-files
make contracts-check
make test-backend
make test-backend-postgres
make test-admin
make test-mobile
```

CI additionally runs the legacy and SQL Server workflows. A change touching
only the platform still needs the generated contract to be current.

## 4. Application smoke checks

With the production-like deployment and non-owner role:

1. `GET /health` responds.
2. Staff sign-in works with the seeded/onboarded owner account; a wrong
   password is rejected. **Create shop account** creates a new shop + owner,
   signs them in, and shows the owner on the Team page; a duplicate shop
   address is rejected with 409.
3. The public shop directory and a shop storefront return stock with correct
   availability and price.
4. Create a guest hold, confirm and complete it in the admin, and verify the
   stock movement and notification state.
5. Cancel a `REQUESTED` hold with a reason; verify the cancel button is hidden
   after confirmation unless the owner opts in.
6. Create a special order, quote it, convert it, and verify the reservation uses
   the current shelf price.
7. Sign up a customer with email + password; complete the signup OTP, reset,
   and email-change paths with real SMTP.
8. Register a push device and verify an in-app + push notification arrives and
   appears in the delivery log.
9. Open the admin notification inbox as staff and verify unread counts and
   mark-as-read.
10. Scan a QR code and open an app link on a real Android and iOS device, both
    with the app installed and from a fresh browser.
11. On the Vercel customer app, refresh `/shop/<slug>` and `/want-list`, then
    run a want-list match and availability lookup; confirm no CORS or CSP errors
    in the browser console and that prices are formatted correctly.

## 5. Operational readiness

- Confirm notification failures, retries, and push-device diagnostics can be
  inspected.
- Confirm there is an owner for delivery/account-access incidents and a
  documented escalation path.
- Review rate limits: they are shared by every API instance through the
  `rate_limits` table in PostgreSQL.
- Review staff notification volume; add per-event preferences if the inbox is
  noisy.
- Run the signed-in multi-device session smoke: restore, refresh, logout,
  revoke-all, email change, and a customer action visible on both devices.

## 6. Pilot and rollback

- Onboard one shop first. Verify owner login, stock setup, contact details,
  notification settings, and the owner + customer end-to-end path.
- Use manual billing during the limited pilot.
- Review issues and operational effort before onboarding a second shop.
- Roll back by deploying the previous release artifacts and restoring the last
  verified database backup. Do not hand-edit migrations in a rollback; use the
  migration round trip already tested in step 2.
- Record tested URLs, device results, failures, and fixes in the pilot log.

Forward-looking work is tracked in [`../ROADMAP.md`](../ROADMAP.md).
