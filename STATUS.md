# Card Tracker platform — status

Last updated: **2026-12-03**
Latest commit: see `git log -1`

This file is the current operating snapshot for the multi-vendor platform. It
covers what is in the repository, the current verification matrix, useful
commands, and known limitations. Implementation history and dated validation
logs live in [`CHANGELOG.md`](CHANGELOG.md); forward-looking work lives in
[`docs/ROADMAP.md`](docs/ROADMAP.md); system boundaries and runtime topology are
in [`docs/architecture.md`](docs/architecture.md).

Customer password authentication, the forced mobile sign-in gate, email
authenticity checks, the owner/staff notification inbox, account lifecycle and
session safety, offline/cache safety, market-based stock pricing, stock
archiving, customer wishlists with card-level stock alerts, the cancellation
policy that protects confirmed holds, and recent hold/search/dashboard polish
are implemented and verified. Customers sign in with email + password; OTP
codes are reserved for signup verification, password reset, and email change.
All business-event updates are in-app notifications plus optional push for
signed-in customers, and owners/staff get a per-user inbox in the admin app.
No staff alert emails or guest customer deliveries are sent. Step 5 is in
release-readiness work: validate production links and delivery, then run a
signed-in multi-device smoke before a small pilot.

---

## 1. Repository contents

The repository holds the legacy desktop app and the platform client/server
stack side by side:

| Part | Location | Status |
| --- | --- | --- |
| Legacy Tkinter desktop shop (customer + owner + collection tool) | `legacy/*.py`, `legacy/ui/`, `legacy/services/`, `legacy/database/` | Working; frozen fallback (critical fixes only) |
| Multi-vendor platform API | `backend/` | Implemented through Step 4 + audit hardening, plus Step 5 accounts |
| Vendor web admin | `admin/` | Implemented through Step 4 + audit hardening |
| Customer mobile app | `mobile/` | Password accounts with forced sign-in (Step 5 in progress) |
| Shared API contract | `contracts/` | Committed OpenAPI snapshot and generated TypeScript types |
| Product and engineering docs | `docs/` | Decisions, architecture, roadmap, ADRs, and runbooks |

The platform is the forward path: one cloud API and one admin codebase serving
many shops, with a native customer app on top. The legacy desktop app remains
for the original single-shop workflow until the new stack replaces it; it is
frozen and receives critical fixes only.

---

## 2. Verification status

The matrix below is the current local/CI gate. Detailed dated validation logs
are in [`CHANGELOG.md`](CHANGELOG.md).

| Check | Result |
| --- | --- |
| Pre-commit hooks | `pre-commit run --all-files`: all hooks pass |
| Markdown links | `make docs-check`: all local links resolve |
| Legacy desktop suite (`pytest --cov --cov-branch`) | **351 passed, 100% line/branch** |
| Backend SQLite suite | **484 passed, 14 PostgreSQL tests skipped, 100% line/branch** |
| Backend with PostgreSQL test URLs | **498 passed, 100% line/branch** |
| Backend PostgreSQL-only suite (RLS, customer claiming, notifications, locking, wishlist) | **14 passed** with both test URLs set; otherwise skipped locally |
| Backend customer password tests | `tests/test_customer_passwords.py`: signup, login, reset, change, purpose isolation, rate limits, and session revocation |
| Backend email validation tests | `tests/test_email_validation.py`: normalization, MX checks, disposable providers, resolver outages, production/dev exemptions, caching, API 422s, and demo-seed rejection |
| Backend staff notification tests | `tests/test_staff_notifications.py`: inbox listing/pagination, unread counts, read/read-all, tenant isolation, inactive staff, and every event render/enqueue path |
| Backend account/session tests | `tests/test_customer_accounts.py`: **27 passed**, including per-device logout |
| Backend wishlist tests | `tests/test_wishlist.py`: idempotent add/list/remove, account-only sync, stock-arrival dedupe, push payloads, and notification rendering |
| Backend cancellation policy tests | `tests/test_cancellation_policy.py`: reason validation/status gate, owner opt-in, staff reason/timestamps, reliability labels/counts, and staff-only endpoint |
| Backend Ruff lint / formatting / mypy | Clean |
| Backend dependency audit | `pip-audit --skip-editable`: no known vulnerabilities |
| Alembic `0008_customer_notifications` downgrade → upgrade | Verified on SQLite and PostgreSQL; notification customer RLS policy and push diagnostics recreated; `alembic_version` widened to 64 chars |
| Admin ESLint / TypeScript / production build | Clean |
| Admin Vitest logic/API-client coverage | **31 passed, 100% statements/branches/functions/lines** |
| Admin production source maps | **0** `.map` files in `dist/` |
| Admin Playwright suite | **9 passed** including owner notifications, unread badge, mark-all-read, card thumbnails, and the archive flows |
| Generated API snapshot/types | `contracts/openapi.json` and the generated `contracts/schema.d.ts` regenerated; wishlist and cancellation-policy endpoints/schemas present, no manual type edits |
| Contracts drift | `make contracts-check`: no generated drift |
| Mobile TypeScript / ESLint | Clean |
| Mobile Vitest suite | **74 passed**, including cancellation request bodies and reason helpers |
| Mobile `expo-doctor` | **20/20** |
| Mobile production web export | Passed |
| Mobile browser smoke test | **3 passed**: forced sign-in, protected-route redirect, and signed-in tab navigation |
| Mobile deep-link parser cases | Passed: custom scheme, https, Expo Go, path, slug, bad UUID, traversal, foreign scheme |
| SQL Server Docker schema/E2E | Wired in CI/Makefile; 21/21 assertions pass locally; skips cleanly without Docker |
| Alembic downgrade base → upgrade head | Verified on PostgreSQL and SQLite, including `0024_cancellation_policy` |
| RLS enabled + forced | All 11 tenant tables (including customer-readable `notifications`) plus customer-scoped `push_tokens`, `customer_audit_events`, and `wishlist_items`; CI also asserts each has a policy |

---

## 3. Useful commands

Run these from the repository root unless noted:

| Goal | Command |
| --- | --- |
| Legacy desktop checks | `make check` |
| Legacy desktop coverage | `make cov` |
| Backend SQLite suite | `make test-backend` |
| Backend PostgreSQL suite | `make test-backend-postgres` |
| Backend dependency audit | `make audit-backend` |
| Admin lint, types, coverage, build, Playwright | `make test-admin` |
| Mobile lint, types, coverage, web export | `make test-mobile` |
| SQL Server schema and end-to-end check | `make test-sqlserver` |
| Regenerate the API contract | `make contracts` |
| Verify generated contract files are current | `make contracts-check` |
| Verify Markdown links | `make docs-check` |
| Start the local API and workers | `make dev-api` |
| Full local matrix | `make test-all` |

The root `make test` and `make check` targets run the legacy desktop checks.
Run legacy commands from `legacy/`; run platform checks from their component
directories or through the root Makefile. The backend PostgreSQL helper starts
a disposable local server and applies test URLs automatically. See
[`docs/runbooks/local-development.md`](docs/runbooks/local-development.md) for
the full local workflow, including migrations, demo data, notifications, and
the legacy SQL Server schema.

---

## 4. Current limitations

- Customer accounts are password-first; OTPs are limited to signup
  verification, password reset, and email change. The backend issues rotating
  refresh tokens, supports per-device logout and revoke-all session actions,
  requires an OTP to the new address before changing email, and writes
  customer-scoped account audit rows. The mobile app persists and rehydrates the
  session across app restarts. A customer-facing audit/activity screen is not
  exposed yet.
- Sign-out and revoke-all stop refresh immediately but cannot invalidate an
  already-issued access JWT before its 12-hour expiry. Deleting or deactivating
  the account is enforced on the next request because `is_active` is checked.
- Delete account is a soft close, not a full erasure: the customer row,
  profile, audit rows, and shop history are retained, while delivery stops and
  every session is revoked. A support-assisted erasure process is still needed
  for full data-deletion requests.
- Guest rows are still device-local until a customer verifies the same email.
  Push delivery, persisted offline caching, localization, and browser smoke
  coverage are implemented. Cached reads work offline, but writes are not
  queued as offline edits and still require a live API request. The signed-in
  native multi-device smoke remains before pilot.
- Printed QR codes can use the canonical HTTPS public app URL and still fall
  back to the `cardtracker://` custom scheme, but production domain
  configuration and app-store install paths still need final deploy-time setup.
- Notification delivery is gated by customer preferences at the worker level,
  so push (and the idle email path) respect opt-out, quiet hours, and
  per-channel toggles; in-app feed rows always appear for signed-in customers.
  The customer delivery log is per-channel: one business event can appear as a
  separate in-app and push entry. It returns rendered titles but deliberately
  omits message bodies so unsubscribe tokens do not leak.
- Push-device diagnostics show the last sanitized error and failure count on the
  token, and invalid provider tokens are revoked automatically. A customer can
  re-enable delivery by registering the device again.
- Restock alerts are one-shot and in-app/push-based for signed-in customers.
  Guest alerts stay pending and are claimed once the same email signs in, so
  the first restock after signing in fires them. Alert links prefer the
  canonical public app URL while remaining compatible with the custom-scheme
  fallback.
- Favorite-shop stock notices are account-backed delivery subscriptions synced
  with the customer's hearts. An arriving card triggers one in-app + push notice
  per follower with a card deep link, and a CSV import triggers one summary; guests
  keep their visible favorites locally but receive no remote notification. The
  favorites screen now states whether new-stock alerts are on, shows a bell on
  each followed shop, and links to account notification settings.
- Wishlists are card-level, not shop- or variant-specific. The saved list is
  device-local first and syncs to the account when signed in; guests can save
  cards but receive no stock-arrival notice until they sign in. Notifications
  are deduped per stock row for 30 days, so a restock under the same row does not
  repeat, while a new row for the card can notify again.
- OTP, guest-create, and sign-in rate limiting (per address, and per account
  after 20 wrong passwords in 15 minutes) is counted in the `rate_limits` table on
  PostgreSQL, so every API instance shares it (SQLite counts in memory); the per-email challenge cooldown is also database-backed.
- The PostgreSQL-only tests skip locally unless the two test URLs are set;
  SQLite cannot exercise RLS, row locking, or the last-copy race.
- The admin static host must serve the CSP/security headers from
  `admin/public/_headers`; Vite only applies them in dev/preview.
- On web, the mobile preview stores guest tokens in AsyncStorage because
  SecureStore has no web implementation; native builds use SecureStore.
- `npm audit` reports three moderate Expo transitive `minimatch` findings.
  Fixing them requires a breaking Expo downgrade (`npm audit fix --force`), so
  they are tracked rather than forced.
- Special-order quotes are explicitly indicative, not price locks; conversion
  holds stock at the stock row's current shelf price. This is documented in
  [`docs/product-decisions.md`](docs/product-decisions.md) and reflected in
  mobile and admin copy. Price locks remain a possible post-pilot feature.
- Not in v1: online payments, shipping, tax, refunds, white-label apps,
  additional games, and Pi integration.

---

## 5. Documentation map

| Topic | Document |
| --- | --- |
| Documentation index | [`docs/README.md`](docs/README.md) |
| Repository overview and quick start | [`README.md`](README.md) |
| Implemented changes and validation logs | [`CHANGELOG.md`](CHANGELOG.md) |
| System boundaries and runtime topology | [`docs/architecture.md`](docs/architecture.md) |
| Forward-looking work | [`docs/ROADMAP.md`](docs/ROADMAP.md) |
| Product decisions | [`docs/product-decisions.md`](docs/product-decisions.md) |
| Customer account design | [`docs/customer-accounts.md`](docs/customer-accounts.md) |
| Architecture decision records | [`docs/adr/`](docs/adr/README.md) |
| Operational runbooks | [`docs/runbooks/`](docs/runbooks/README.md) |
| API contract generation | [`contracts/README.md`](contracts/README.md) |
| Legacy desktop app | [`legacy/README.md`](legacy/README.md) |
