# Changelog

This file records implemented platform changes and dated validation history.
For the current operating snapshot see [`STATUS.md`](STATUS.md); for forward
work see [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Implementation history

### Repository restructure — 2026-12-02 to 2026-12-03

- Moved the committed OpenAPI snapshot and generated TypeScript types into
  `contracts/` and made contract generation deterministic and drift-checked in
  CI.
- Isolated the frozen Tkinter app, its packaging, tests, SQL Server schema, and
  legacy scripts under `legacy/`; root Make targets remain as delegating
  aliases.
- Split the former monolithic status document into the current `STATUS.md`,
  `CHANGELOG.md`, `docs/ROADMAP.md`, `docs/architecture.md`, ADRs, and runbooks.

### Staff API module split — 2026-12-03

- Split the 1,800-line `app/api/staff.py` into an `app/api/staff/` package with
  a shared helper module and separate route modules for authentication,
  notifications, team/audit, catalog search, stock, reservations, card
  requests, dashboard, and settings.
- Preserved every route path, response model, and the OpenAPI contract; only
  the test monkeypatch targets for stock pricing moved to the new module.

### Mobile tab navigation — 2026-12-03

- Added persistent bottom tabs for Home, Favorites, Wishlist, Restock alerts,
  Special orders, and Account. The tabs sit inside the existing authenticated
  stack guard, so signing out still removes them immediately.
- Moved the six top-level screens under `mobile/src/app/(tabs)/`. Their URLs
  stay the same, and the existing home shortcuts, deep links, and post-login
  redirects keep working.
- Detail, checkout, scanner, request-detail, and notification-log screens stay
  on the root stack above the tabs, preserving back navigation and modal
  presentation.
- Added an end-to-end check that a signed-in customer can see and move between
  the top-level tabs.

### CI and operations hardening — 2026-12-03

- Expanded Dependabot to cover backend pip and both npm projects in addition to
  legacy pip and GitHub Actions.
- Added a backend `pip-audit` job and tightened the PostgreSQL CI assertion to
  require RLS enabled, forced, and policy-covered on all 14 protected tables.
- Added a dependency-free Markdown link checker, exposed as `make docs-check`,
  run in pre-commit, and wired into a docs CI workflow.
- The backend container now runs as the unprivileged `appuser`.

### Phase 0 — backend foundation

- Tenant/settings/user/card/stock/reservation models and Alembic baseline.
- Public shop directory and profile, stock search with filters, facets and
  cursor pagination, card detail, and shop branding.
- Reservation engine:
  - `REQUESTED → CONFIRMED → READY → COMPLETED`, plus `CANCELLED` / `EXPIRED`.
  - All-or-nothing holds, `reserved <= quantity` protection, stock movement
    ledger, idempotency keys, partial completion, automatic expiry.
  - Guest reservations with a per-reservation access token.
- Staff auth (email + password + JWT), dashboard, settings, and role checks.
- Scryfall bulk JSONL importer and a demo seed CLI.
- Docker Compose with PostgreSQL, API, and worker services; `.env.example`;
  backend README.

### Step 2 — stock import/export

- CSV export doubles as the import template.
- Import defaults to `dry_run=true`, matches on set + collector number +
  variant (finish/condition/language), treats quantity as absolute on-hand,
  refuses to break existing holds, and records `IMPORT` movements.
- Check-then-apply UI in the admin with per-row validation feedback.
- ManaBox collection exports are also accepted. Header aliases, normal/foil
  finishes, and ManaBox condition names are normalized; distinct foil and
  nonfoil variants remain separate stock rows.
- Shop owners configure Scryfall pricing in Settings: prices below the minimum
  use the minimum, while prices at or above it receive the configured markup
  and round upward to a whole shop-currency unit.
- With automatic pricing enabled, stock imports use the Scryfall price for the
  matching finish; rows without a market price are skipped. The Scryfall
  pricing worker refreshes the catalog nightly at 02:00 UTC and recalculates
  existing shop stock from market data, never from its previous sale price.
  Shops using currencies without a matching Scryfall price use the latest
  published daily reference exchange rate.

### Stock archiving — 2026-11-08

- Staff can archive every active stock row for the current shop with
  **Archive all stock** in the admin. Rows are soft-archived with
  `stock.archived_at`, so reservation lines, stock movements, and history keep
  their foreign keys.
- Archived rows disappear from the active admin stock list, the public
  storefront (list, detail, facets, and search), new customer and staff holds,
  special-order conversion, restock alerts, Scryfall repricing, dashboard
  low/stale counts, and the default CSV export.
- The admin has a separate **Archived** stock tab with a per-row **Restore**
  action. The API exposes `GET /v1/staff/stock?archived=true` and
  `GET /v1/staff/stock/export.csv?archived=true`.
- Re-importing the same card and variant through CSV, or creating it through
  the staff stock API, automatically clears `archived_at` and restores the
  existing row instead of rejecting it as a duplicate. A restore is refused if
  the new quantity would fall below the row's reserved copies.
- Existing reservations remain valid. Completion and cancellation can still
  change archived rows, and the archive response reports how many reserved
  copies remain held. New holds treat archived stock as unavailable.
- Archiving does not change `is_online`; restoring a row preserves its previous
  visibility setting. Audit actions are `stock.archive_all` and
  `stock.restore`.
- Migration `0011_stock_archive` adds `stock.archived_at` and the
  `(tenant_id, archived_at)` index.

### Archive deletion and retention — 2026-11-09

- The archived tab can permanently delete one card (**Delete**, with an inline
  confirmation) or the whole archive (**Delete all archived**, with a
  confirmation panel). Deletion only ever targets rows that are already
  archived; active stock is never touched.
- `DELETE /v1/staff/stock/{stock_id}` removes one archived row and
  `DELETE /v1/staff/stock/archive` removes every eligible archived row for the
  shop. Both are tenant-scoped and audited as `stock.delete` /
  `stock.delete_all`.
- Rows with an active customer hold (`stock.reserved > 0` or an open
  reservation line with remaining quantity) are kept. Bulk deletion reports
  how many rows were deleted and how many were kept; the single-row action
  returns `409` for a held row. Rows become eligible once their reservations
  close.
- Reservation history survives deletion. `reservation_lines.stock_id` is now
  nullable with `ON DELETE SET NULL`, so completed/cancelled reservations keep
  their card, price, and quantity snapshots. Stock movements and restock alerts
  for the deleted stock row are removed/detached by their existing foreign
  keys.
- Shop Settings has an **Archived stock** field: delete archived cards after a
  number of days (`0` keeps them forever, maximum 3650). The 60-second expiry
  worker purges expired archived rows for every shop, and listing the archived
  tab performs the same purge lazily so local API-only setups stay consistent.
  Automatic purges are audited as `stock.delete_expired`.
- Migration `0012_archive_retention` adds
  `tenant_settings.archive_retention_days` (with a validation check) and makes
  `reservation_lines.stock_id` nullable with `ON DELETE SET NULL`.
  Downgrading removes detached reservation lines because the older schema
  cannot represent them.

### Activity log retention — 2026-11-30

- Shop Settings has an **Activity log** field: delete activity entries after a
  number of days (`0` keeps the full history, maximum 3650). Existing shops
  start at 90 days.
- The 60-second expiry worker removes expired `audit_events` for every shop and
  records an `audit.cleanup` event. Owners can also press **Clear old activity
  now** in Settings to run the same cleanup immediately; staff receive 403.
- Cleanup is tenant-scoped. The audit entry created by a cleanup is newer than
  the cutoff, so the most recent activity always explains what was removed.
- Migration `0022_audit_log_retention` adds
  `tenant_settings.audit_log_retention_days` with a validation check.

### Card search matching — 2026-11-30

- Card search now trims input and treats whitespace-separated words as
  independent terms. All terms must match the card name, set name, or collector
  number, so mid-word fragments, padded input, and reversed word order work in
  the admin stock search, the shop directory, and the mobile storefront.
- `%`, `_`, and `\` in search text are escaped, so they are matched literally
  instead of acting as SQL `LIKE` wildcards.

### Dashboard sales total — 2026-11-30

- The dashboard now shows a money total beside the sold-today copy count.
- App sales use the price captured on the reservation line; in-store sales use
  the current stock price because their stock movements do not store a price.
- Both totals use the shop's local day boundary and the existing sale movement
  kinds, so they stay consistent with the copy count.

### Reservation completion — 2026-11-30

- The owner can tick **Not found** for a card in the completion table. Its
  remaining held copies are released back to stock, while the found copies are
  sold and the reservation can still complete.
- The order summary shows completed and cancelled/not-found quantities after
  the counter step.

### Customer wishlist — 2026-11-30

- Customers can tap the heart on any stock row or card detail to save a card to
  a new **Wishlist** screen, also available from the home shortcut. The list is
  device-local first, so guests can build it without an account.
- When a signed-in customer saves, removes, or restores the wishlist, the card
  IDs sync to `GET|POST /v1/me/wishlist` and
  `DELETE /v1/me/wishlist/{card_id}`. Local guest entries are pushed to the
  account on sign-in; the account copy restores the list on another device.
- A card is wishlisted once across all shops, not per shop/variant. When any
  online, non-archived stock row for that card gains available quantity, the
  stock-arrival service queues one `WISHLIST_STOCK` in-app + push notice per
  customer and stock row, with shop, card, variant, price, and a card deep link.
- Wishlist rows are customer/card scoped. Migration `0023_wishlist_items` adds
  the table, indexes, unique `(user_id, card_id)` constraint, and Postgres RLS
  for the owning customer plus the trusted wishlist worker context.
- The wishlist screen explains whether in-stock alerts are on, links to account
  notification settings, and opens a card search across shops when a saved card
  is tapped. Guests keep the list on the device but receive no remote notice
  until they sign in.

### Cancellation policy — 2026-12-01

- A customer or guest can cancel only while the hold is `REQUESTED`. Once a
  shop confirms it, cancellation moves to the shop; the customer sees a message
  to contact the shop instead of a cancel button.
- The shop owner may opt into `allow_customer_cancel_after_confirm` in settings
  (default off), which lets customers cancel `CONFIRMED` or `READY` holds too.
- Every customer/guest cancellation requires a reason code; `OTHER` also
  requires a short note. Staff cancellations choose the same reason from the
  reservation detail. Reasons and notes are stored on the reservation and
  included in cancellation notices.
- Staff see an internal, shop-scoped reliability summary for the last 30 days:
  counts plus `NEW`, `RELIABLE`, `SOME_CANCELLATIONS`, or
  `FREQUENT_CANCELLATIONS`. It is derived from reservation history, never shown
  to customers, and never counts expiries before confirmation or staff
  cancellations against the customer.
- Migration `0024_cancellation_policy` adds cancellation metadata, confirmation
  timestamps, the tenant-customer index, and the settings flag.

### Step 3 — staff, audit, and rate limits

- Owner staff management: add, promote/demote, deactivate, reset password;
  last-active-owner and self-deactivation guards.
- Append-only audit trail between retention cleanups for stock, imports,
  reservations, settings, team, and special-order actions, exposed with action
  filters in the admin.
- In-process sliding-window rate limits on staff login, reservation creation,
  restock subscriptions, and special-order creation.
- Migration `0002_audit_and_user_status`.

### Step 4 — restock alerts, special orders, notifications

Restock alerts:

- Guest email subscriptions per card + finish/condition/language.
- Idempotent subscribe; unsubscribe with alert id + email in a JSON body
  (always returns 204, and never puts the address in a URL).
- One-shot `notified_at`; alerts fire when a variant returns to stock via
  create, update, manual adjust, CSV import, an offline → online toggle, or a
  reservation release.
- No notification while stock is offline or still unavailable.
- Alert rows are locked while being claimed so parallel stock changes do not
  double-send. A permanently failed delivery releases the alert for a later
  restock attempt.
- Admin stock rows show a “N waiting” demand badge.

Special orders:

- Guest create/track/accept quote/cancel with a per-request access token.
- Statuses: `REQUESTED → QUOTED → ACCEPTED → CONVERTED`, plus `DECLINED`,
  `EXPIRED`, `CANCELLED`.
- Staff queue with quote (price, optional expiry, note), decline, and convert.
- A quote cannot be created with an expiry in the past. Accepting an expired
  quote moves it to `EXPIRED` and notifies the customer.
- Staff can decline an `ACCEPTED` request; abandoned `ACCEPTED` requests expire
  after 14 days.
- Conversion requires the exact catalog card and variant in stock, creates a
  linked `CONFIRMED` reservation, and holds stock immediately.
- Stale quotes expire automatically in the expiry worker.

Notifications:

- Outbox delivery worker iterating tenants to satisfy RLS.
- `console` (default) and `smtp` backends using the standard library; `none`
  disables delivery without marking queued mail as sent.
- Console output is redacted to the rendered subject; recipients, bodies, and
  customer details are not written to logs. Failed deliveries store only the
  exception type/SMTP code.
- Retry with 60 s doubling backoff, capped at one hour, default 8 attempts.
- Customer and staff emails for reservation create/ready/cancel/expire/complete,
  quote/decline/accept, conversion, and restock events. Staff alerts fall back
  to the public contact email when `notification_email` is unset.
- Docker Compose `notifications` worker and documented environment variables.

Database:

- Migration `0003_requests_alerts`: `card_requests`, `restock_alerts`,
  notification delivery columns (`recipient`, `attempts`, `next_attempt_at`),
  indexes, and RLS policies on both new tables.

### Audit hardening — 2026-10-28

Correctness and security fixes applied after the first platform audit:

- Price, newest, and name cursors now use a composite `(sort value, id)`
  keyset cursor with a stable tie-breaker, so pagination cannot skip or repeat
  rows when prices/names collide.
- Invalid request payloads return 422 errors with only `type`, `loc`, and
  `msg`; FastAPI's default `input`/`ctx` fields are stripped so a mistyped
  password is never echoed in the response or browser devtools.
- Guest reservation idempotency tokens are derived with HMAC from the
  idempotency key. New idempotency rows store only the reservation id, never a
  usable guest credential; expired keys are pruned on the next create.
- Restock unsubscribe moved from `DELETE ...?email=...` to
  `POST .../unsubscribe` with a JSON body, keeping addresses out of URL logs.
  The app now also uses a signed, tenant/alert-scoped token, with an HTML
  confirmation page and an RFC 8058 one-click endpoint for email clients.
- Reservation expiry, customer cancellation, and completion now enqueue
  customer email notifications; staff recipients fall back to the public
  contact address.
- Restock alerts now also fire on offline → online and reservation release,
  and permanent delivery failure clears the one-shot marker.
- Special orders reject past quote expiries, notify when an expired quote is
  accepted, allow staff to decline `ACCEPTED` requests, and expire abandoned
  accepted requests after 14 days.
- New stock rows must use the shop currency and a 2–5 letter language code.
- Demo seed sets tenant context before inserting tenant-owned rows and sets a
  default `notification_email`.
- Compose creates a non-owner `cardtracker_app` role; migrations run as the
  schema owner through `CARDTRACKER_MIGRATION_DATABASE_URL`.
- Admin production bundles no longer include source maps; CSP and security
  headers are in `admin/public/_headers` and Vite dev/preview. The client logs
  only sanitized error type/status in development, has a render error boundary
  and global error handlers, and the queue/dashboard poll every 20 seconds.
- The admin transition map no longer offers the invalid
  `REQUESTED → READY` jump.

### Vendor web admin

Pages:

| Route | Purpose |
| --- | --- |
| `/login` | Shop slug + email + password |
| `/` | Dashboard: pending holds, active holds, special orders, sold today (copies and money total), low/stale stock |
| `/stock` | Search, counts, price/visibility, adjustments, in-store sales, CSV import/export, archive-all, archived-view restore/delete, retention-aware archived view, waiting-demand badge |
| `/reservations` | Status queue, confirm/ready/cancel, partial completion; auto-refreshes every 20 s |
| `/requests` | Special orders: quote, decline, convert to reservation |
| `/team` | Owner-only staff management |
| `/activity` | Owner-only audit trail |
| `/settings` | Branding, hold duration, payment instructions, contact, directory opt-in, printable shop QR |

Colour-coded stock/status values always include a text label. The production
bundle has no source maps; `admin/public/_headers` supplies CSP and browser
security headers. Client logging is development-only and records sanitized
error metadata (type/status), never request bodies or tokens.

### Step 5 — customer mobile app and password accounts (2026-10-29)

The customer app now exists as a working vertical slice behind a mandatory
email + password sign-in:

- Expo SDK 58 + React Native + TypeScript + Expo Router, with a generated API
  types snapshot and TanStack Query hooks.
- Shop directory with search and pull-to-refresh.
- Storefront with live stock, search, sort, availability filter, and
  cursor-based load-more pagination.
- Per-shop local cart persisted on the device.
- Guest reservation form, idempotent submission, confirmation with countdown,
  local hold history, detail refresh, and cancellation.
- Guest reservation tokens use SecureStore on native platforms; the web
  preview falls back to AsyncStorage.
- Dedicated card-detail route with a large image, price, live availability,
  variant metadata, add-to-hold controls, and a link back to the shop.
- In-store QR entry: `expo-camera` scans shop and card codes, with manual
  shop-code entry as the fallback on web and when the camera is unavailable.
- Deep links `cardtracker://shop/<slug>` and
  `cardtracker://shop/<slug>/card/<stock-id>` open the same routes on cold start
  or while running. The parser also accepts the equivalent `https` path, Expo Go
  `exp://…/--/…` links, a bare path, or a slug, and rejects other schemes/paths.
- The vendor admin renders the shop QR code (and copy/download actions) from
  **Settings**, entirely in the browser.
- Sold-out card detail offers a single-opt-in restock alert. Alerts have a
  dedicated list screen and can be removed with a signed manage token.
- Restock emails contain a card deep link, an unsubscribe link, and RFC 8058
  `List-Unsubscribe` / `List-Unsubscribe-Post` headers. Unsubscribe works from
  the app, an HTML confirmation page, or a one-click POST.
- Special-order request form, local request list, live status detail, quote
  accept, and cancel. The guest request token is stored in SecureStore.
- Global customer account per verified email, secured by a password. New
  customers verify ownership of the email with a six-digit OTP, then choose a
  password; returning customers sign in with email + password. The API stores
  the code as an HMAC-derived challenge, never plaintext, and the notification
  worker delivers signup, reset, and email-change codes through the existing
  outbox. `CustomerOut.has_password` tells the app whether a password is set
  without exposing the hash.
- `/v1/me` profile, reservations, card requests, restock alerts, wishlist,
  notification delivery rows, and push devices, including account-side cancel,
  quote accept, and alert deletion. The delivery log returns rendered titles
  only, and the push-device list exposes diagnostics without the raw token.
  Signing in claims unowned guest rows with the same email across shops; rows
  owned by another customer are never reassigned.
- Account access tokens are short-lived and paired with a rotated refresh token.
  The app persists both in secure device storage and rehydrates the session on
  cold launch. Logout sends the current device's refresh token so only that
  session is revoked; an empty logout body keeps the legacy account-wide
  revocation for older clients. `POST /v1/me/sessions/revoke-all` ends every
  active refresh session. Mobile provides **Sign out** and **Sign out all
  devices** with confirmation copy that matches the 12-hour access-token limit.
- Account deletion is a soft close: it deactivates the customer, revokes every
  refresh session, stops notification delivery, and keeps shop history with its
  tenants. The same email cannot sign in again without support, and device-local
  guest data remains. The full lifecycle matrix is in
  [`docs/product-decisions.md`](docs/product-decisions.md).
- Special-order quotes are explicitly indicative. Conversion creates the linked
  reservation at the stock row's current shelf price; customer and staff copy no
  longer implies a price lock.
- Email changes require an OTP sent to the new address. Verification rejects a
  target address already owned by another account, revokes existing refresh
  sessions, issues a fresh token pair to the current device, and claims unowned
  guest rows that use the new email.
- Global customer account/session events (login, refresh, logout, profile
  update, email change, deletion, and session revocation) are stored in
  `customer_audit_events`. The table is customer-scoped by PostgreSQL RLS and is
  deliberately separate from the tenant audit trail.
- The app combines `/v1/me` rows with device-local guest rows, preferring the
  account copy on duplicate IDs. Signed-in create forms lock the account email
  and still return a guest token for local detail.
- The signed-in `/notifications` screen shows per-channel delivery status,
  sanitized failures, active/revoked push devices, pull-to-refresh, and
  cursor-based load-more. It links back to Account for preference changes.
- Mobile checks: TypeScript, ESLint, Vitest logic coverage, `expo-doctor`,
  production web export, and a local browser smoke test that confirms the forced
  sign-in gate, the sign-in screen, and protected-route redirects, plus
  authenticated QR/manual entry, card detail, add-to-hold, restock
  subscribe/unsubscribe, special-order create, staff quote, and quote accept.
  Password signup/login/reset, account/OTP/claim behavior, and session safety
  are covered by backend SQLite and PostgreSQL tests.

The main Step 5 items are now implemented: push notifications, persisted
offline caching, locale support, mobile browser smoke coverage, account
lifecycle/session safety, account profile update/delete flows, and a customer
notification delivery log with push-device diagnostics. The remaining focus is
release QA, the signed-in multi-device smoke, and production app-link
validation. Printed codes still use the custom scheme, and universal links on a
public HTTPS domain are configured but not yet validated in production.

### Card thumbnails in admin reservations and special orders — 2026-11-12

- Admin reservation details show a thumbnail on every card line, in both the
  read-only list and the complete-at-counter table. Special orders show the
  linked catalog card's thumbnail in the queue row and the quote/decline/convert
  panel.
- Reservation line and card-request responses now carry `image_small` and
  `image_normal` from the catalog card. The card request keeps the image nullable
  for free-text requests that have no catalog card.
- The quote form hint now says the customer is notified in the app instead of
  being emailed, matching the OTP-only email flow.

### Notification rework — email limited to account OTPs — 2026-11-12

- Business events no longer send email. Email is reserved for account-security
  OTP codes: customer signup verification, password reset, and email-change
  verification. Everyday customer sign-in uses a password and sends no email.
- Customer event notifications — reservation status changes, quote
  quoted/declined/expired/converted, and restock available — are in-app rows in
  the signed-in customer feed plus a push row when the customer allows push.
  In-app rows are marked sent at creation (the feed is the delivery), so the
  worker only drains OTP email and push rows.
- Staff alert emails are gone: `RESERVATION_CREATED`,
  `CARD_REQUEST_CREATED`, and `CARD_REQUEST_ACCEPTED` no longer send email. The
  admin dashboard and queues cover those events. The "Reservation alert email"
  setting was removed from the staff settings API and the admin Settings page;
  the database column stays for compatibility.
- Guest customers receive no customer notifications: event notifications
  enqueue only when a customer account owns the row. Staff still get admin-inbox
  rows for guest reservations and requests. Guest restock alerts stay pending
  rather than being marked notified, so they are claimed — and fire on the next
  restock — once the same email signs in.
- Mobile copy follows the change: restock alerts say "notify" instead of
  "email", guests are pointed at sign-in, the email preference toggle was
  removed from Account (the API field stays for compatibility), and the
  notifications screen describes push and in-app delivery. SQLite and
  PostgreSQL suites cover both customer and guest paths at 100% coverage.

### Owner/staff notification inbox — 2026-11-13

- Staff notifications reuse the existing `notifications` table with one
  `channel="in_app"` row per active owner/staff account, so each team member has
  their own read state. No migration or new audience column was needed.
- The inbox is queued inside the business transaction for: new customer
  reservations, customer-cancelled reservations, expired holds, new special
  orders, customer-accepted quotes, and customer-cancelled special orders.
  Actions taken by staff themselves do not notify staff.
- `GET /v1/staff/notifications` returns rendered titles/bodies, the action link,
  cursor pagination, and the unread count. `POST /v1/staff/notifications/{id}/read`
  and `POST /v1/staff/notifications/read-all` clear unread state with tenant and
  user filtering.
- The admin app has a Notifications page and nav entry with an unread badge. The
  badge and list poll every 20 seconds; read-all is idempotent.
- Backend coverage includes rendering for every staff event kind, pagination,
  unread counts, tenant/user isolation, inactive-staff filtering, and event
  enqueue paths for reservations, expiry, and special orders.

### Customer passwords and forced sign-in — 2026-11-13

- Customer accounts now use email + password for sign-in. `POST /v1/auth/login`
  verifies the stored password hash and returns a short-lived access token plus
  a rotated refresh token. Failed passwords return the same generic error as an
  unknown email so the endpoint does not reveal which accounts exist.
- New customers create an account with `POST /v1/auth/signup/request` followed
  by `POST /v1/auth/signup/verify` (email, 6-digit code, password). A legacy
  passwordless account sets its first password through the same flow; an
  account that already has a password returns `409`.
- Forgot-password uses `POST /v1/auth/password/reset/request` then
  `POST /v1/auth/password/reset/verify` (email, code, new password). Resetting
  or changing a password revokes every refresh token and returns a fresh
  session. Signed-in customers can set or replace their password with
  `POST /v1/me/password`, proving the current password when one exists.
- OTP challenges now carry a `purpose` (`login`, `signup`, `password_reset`,
  `email_change`), so a code issued for one flow cannot be replayed in another.
  Migration `0014_customer_auth_purposes` adds the column and the
  `ix_otp_email_purpose_created` index; the worker selects the matching email
  template by purpose.
- Email templates are purpose-specific: "Verify your Card Tracker email"
  (signup), "Reset your Card Tracker password", "Confirm your new Card Tracker
  email", and the legacy sign-in code template.
- The mobile app gates the whole platform behind authentication. Expo Router's
  `Stack.Protected` hides every shop, cart, hold, alert, request, and account
  route until the session is hydrated and signed in; an unauthenticated visit to
  a protected route redirects to `/login?next=...` and returns there after
  sign-in. The sign-in screen also offers create-account and forgot-password
  flows, keeps the English/Serbian toggle, and shows password-set status in
  Account.
- The legacy `/v1/auth/otp/request` and `/v1/auth/otp/verify` routes remain for
  older clients, but the mobile app no longer uses OTP for everyday sign-in.

### Email authenticity checks — 2026-11-13

- Every email entry point now normalizes the address and requires the domain to
  publish MX records: customer signup, password reset, email change, guest
  reservations, restock alerts, special orders, staff creation, and the demo
  seed. Addresses on known disposable/temporary providers are rejected.
- Login and OTP-verification payloads intentionally skip the DNS check so an
  existing account can still sign in during a resolver outage; OTP verification
  already proves control of the mailbox.
- The check is DNS-only. It does not connect to remote SMTP servers, which would
  be slow, unreliable, and an SSRF risk. A definitive "no MX" response is
  rejected; a transient resolver failure is logged and allowed so a DNS outage
  does not block all signups.
- `CARDTRACKER_EMAIL_DOMAIN_CHECK_ENABLED` (default `true`) is a kill switch and
  `CARDTRACKER_EMAIL_DOMAIN_CHECK_TIMEOUT_SECONDS` (default 3) bounds lookups.
  Reserved `example.com`/`.test`/`.invalid` domains are exempt only outside
  production so the demo seed and tests stay offline-friendly.
- Mobile already renders the API's 422 detail in the sign-in, create-account,
  reset, and email-change forms, so no client-side change was required.

### Project review fixes — 2026-12-27

- Customers stay signed in through outages and across several tabs. The
  wishlist and favorites follow the account, and dark mode covers every screen.
- Shop admin: add a single card from the catalog, load long lists page by page,
  refuse a recount when the count changed in the meantime, and clear saved
  default filters.
- Rate limits are shared by every API instance through PostgreSQL, sales history
  survives deleting stock, a CSV import sends one notification, and quiet hours
  delay messages instead of dropping them.
- Migrations `0026` to `0028` tie staff sign-up and password-reset codes to one
  shop, keep stock movements after their stock row is deleted, and add the
  `rate_limits` table.
- Backend dependency versions are pinned, and the mobile Playwright tests run in
  CI.

### Tablet and phone-size fixes — 2026-12-28

- Customer app: the cancel window fits small screens, shop data saved on the
  device is refreshed after a reload, restock alerts can be renewed after they
  were sent, and only active holds show the time left.
- Shop admin: every page fits a 360px wide phone, table buttons stay in view,
  and buttons and checkboxes are larger on touch screens.
- API times always carry a UTC zone, exact card names come first in catalog
  search, and list suggestions must share at least half of the longer words.

### Any version in list search — 2026-12-28

- "Search by list" offers **Any version** for each card and shows every print
  that shops have in stock, with set, finish, condition, language, and price.
  It is chosen automatically when a line names no set or collector number.
- `POST /v1/want-list/availability` accepts `any_version` per item and returns
  the print of each stock row; `POST /v1/cards/want-list/match` returns
  `any_version` per row. Copies that are fully held are left out.
- Both apps choose singular or plural words by count, so a single result
  reads "1 card" instead of "1 cards".

### Customer home by what each shop has for you — 2026-12-28

- The customer home sizes and orders shops by what they have for that customer,
  not by how big or busy they are: shops keeping their cards first, then shops
  with cards from their wishlist, then favorites and shops they reserved at,
  then every other shop.
- A shop that is keeping cards shows how many are ready, until when, and a
  button to the pickup code. A first visit explains the wishlist instead.
- `POST /v1/shops/card-matches` takes card ids and returns the shops that have
  them now, with the cheapest copy of each and no quantities. It needs no
  account, so it works for a wishlist kept on a signed-out device.
- Shop search on the home screen says "In stock" or "Last one" instead of the
  exact number of copies.

### Opening hours — 2026-12-28

- Shop owners set their usual week in Settings: each day is closed or has one
  opening and closing time, and a close after midnight is allowed. Hours are off
  until the owner enters them.
- Customers see "Open till 20:00" or when the shop opens next on the home screen
  and the storefront, which also lists the whole week. The shop's own time zone
  decides. Shops that are done for today move down, unless they keep the
  customer's cards or have a card from the wishlist.
- `hours` in shop responses and `PATCH /v1/staff/settings` now has a fixed shape,
  `{"mon": {"open": "10:00", "close": "20:00"}, "tue": null, …}`, or `null` when
  not set. Other shapes are refused.
- A hold never ends while the shop is closed. If its time would run out then, it
  lasts until closing time on the next day the shop opens. Holds confirmed
  earlier, and shops without hours, keep the plain hold duration.

### Every shop has opening hours — 2026-12-28

- Shop owners see a reminder on every page until they set their opening hours.
  Hours can then be changed but no longer hidden: `PATCH /v1/staff/settings`
  refuses `"hours": null`.
- Owners can choose "Open 24/7" instead of times. It is saved as 00:00 to 24:00
  on every day; 24:00 is refused in any other week.
- Customers see hours for every shop, in the same place and style. A shop that
  has not set them reads "Open 24/7". `hours` stays `null` for it in responses.
- Holds at a shop open 24/7 keep the plain hold duration.

### Hold time starts on confirmation — 2026-12-28

- The hold time starts when the shop confirms a request. Until then the cards
  stay reserved, and both apps say the time has not started.
- A request the shop does not answer within 3 days is released, and the customer
  and the shop are told so. Until then the shop gets one reminder a day in its
  Notifications, covering every waiting request.
  The customer or the shop can still cancel. Special orders turned into holds
  start right away, because the shop does that itself.
- The home screen asks for the latest state of open holds when it opens and once a
  minute, also for customers who are not signed in.
- `expires_at` is `null` in reservation responses until the shop confirms;
  `confirm_by` says when a waiting request is released.
  Requests already waiting when this is deployed follow the new rule too.
- Migration `0029_hold_time_starts_on_confirm` lets the column be empty.

### One look for every customer page — 2026-12-28

- Every page of the customer app now follows the new home screen: one soft green
  panel for what matters most, white panels without outlines for the rest, two
  text weights, sentence case, and text of at least 14 px outside the tab bar.
  Orange is only used for a quote that waits for the customer's answer.
- The rules live in `look()` in `mobile/src/theme.ts`, and the pages are built
  from shared parts (`Page`, `Panel`, `Notice`, `LinkRow`, `Chip`, `Stepper`,
  `ConfirmDialog`, `OrderHero`, and others).
- Shop, card, filter, and list-search pages no longer show how many copies a
  shop has. They say "In stock", "Last one", or "Sold out".
- Everything that can be pressed is at least 44 px, text contrast is at least
  4.5:1 in light and dark, and the settings switches now have names for screen
  readers.
- Hold, special-order, and notification pages have a back arrow even when they
  are opened from a link.

### Scryfall's new price file — 2026-12-28

- The nightly price update works again. Scryfall replaced its bulk file with a
  compressed file that has one card per line (`jsonl_download_uri`), so the
  update could no longer find its download and had been failing since at least
  2026-12-26. Prices stayed at their last update.
- A download that ends early, or a damaged line, stops the update with an error.
- The `ijson` package is no longer needed and was removed.

### Top and bottom bars as wide as the page — 2026-12-28

- In a wide browser window, the page title, back arrow, and header buttons of
  the customer app line up with the page below them, and the tab bar is as wide
  as its panels. On a phone the tab bar still fills the screen.
- The page width is set once, as `pageWidth` in `mobile/src/theme.ts`.

### Customer pages fill a PC screen — 2026-12-28

- From 1,000 px wide, the customer site uses pages of up to 1,200 px instead of
  720. Phones and narrower windows keep their layout, and a window that is
  resized switches by itself.
- One menu at the top replaces the tab bar there. It has the page's search, the
  scan button, and the account, and stays in place on every page.
- Home has the shops on the left and the wishlist, special orders, list search,
  and past holds on the right. The wishlist says which shop has each card.
- A shop keeps its details and filters in view on the left, next to a grid of
  cards with large pictures. Filters apply as they are set.
- A card shows its picture on the left and its price and details on the right.
  The other pages use two columns; signing in stays narrow.
- An odd last tile under "All shops" now lines up with the tiles above it.
- Sizes are in `mobile/src/theme.ts` (`widePageFrom`, `widePageWidth`), and
  `useWide` in `mobile/src/state/wide.ts` tells a page which layout to use.

### The price refresh button works again — 2026-12-28

- "Update prices from Scryfall now" in the shop settings failed on the live
  site and showed a network error. PostgreSQL rejected its query, because it
  cannot compare the JSON columns of a card to remove duplicates.
- The button's tests only ran on SQLite, which allows such a query. It now also
  has a test on PostgreSQL.

### The price refresh also updates mana values — 2026-12-28

- "Update prices from Scryfall now" also saves the mana value of the cards in
  stock. It was 0 for cards added before the app stored mana values, which made
  the mana value filter useless.

### Email sending checks the mail server's certificate — 2026-12-28

- The backend encrypted its connection to the mail server but accepted any
  certificate, so someone intercepting the traffic could have read the SMTP
  password and the sign-in codes. It now refuses a server whose certificate is
  not valid for `CARDTRACKER_SMTP_HOST`.

### Shop pages in the style of the customer app — 2026-12-28

- The shop admin has a new design with the colours, type, and light and dark
  themes of the customer app. On a PC a list and the chosen item stand side by
  side; on a phone each has its own screen and the menu is at the bottom.
- The first page is now **Today**. It lists the people to help, longest wait
  first, and every step can be done there.
- The shop marks each requested card as found or missing before it confirms a
  hold. Missing cards are released; the rest stays on hold.
- A pickup code can be typed on every page to open its hold.
- Counts change with − and + in the list. One card can be archived, with
  `POST /v1/staff/stock/{stock_id}/archive`.
- Settings are split into topics, including the team and the activity log, and
  opening hours show what customers will see.
- Staff lists accept `status=OPEN` and `status=FINISHED`, and a hold in a list
  has its number of cards (`copy_count`).
- The admin and its notifications say "hold" where they said "reservation".
- Removed: saved default filters, the low-stock tile, and the note field for a
  stock adjustment. The adjustment endpoint is unchanged.

### Card pictures can be enlarged on the shop pages — 2026-12-28

- Resting the mouse on a card picture shows it large beside it. A click or tap
  shows it over the whole page, as in the customer app; the next click, or Esc,
  closes it. It works in holds, special orders, stock, and when adding a card.

### The risk of cancelling is easy to see again — 2026-12-28

- An open hold shows "Risk of cancelling" (low, medium, high, or not known yet)
  above its cards, with the counts behind it. The new shop pages had only kept
  the counts, in small print at the bottom.

### Opening a new shop — 2027-01-01

- The suggested shop address keeps Serbian letters as plain ones, in Latin and
  Cyrillic: "Čarobnjak Šabac" gives `carobnjak-sabac`. They used to be dropped.
- A hyphen can be typed in the shop address. It was removed at once before.
- The form says that customers see the sign-up email on the shop page.

### Shop currency — 2026-12-30

- The owner chooses the shop's currency under **Settings → Currency**: EUR, RSD,
  USD, GBP, CHF, JPY, CAD or AUD. New shops still start in euros.
- A change converts every stock price, archived cards included, and the shop's
  price rules at the daily rate. Dinars and yen are rounded to whole amounts.
  Prices that follow Scryfall are worked out again from the market.
- Holds and special orders keep the currency and price they were agreed in.
  Today's sales total converts the ones that are collected after a change.
- Migration `0031_sale_currency` adds `stock_movements.currency`.

### Holds, orders, prices and messages that went wrong — 2026-12-28

- A special order for a card the customer only typed can become a hold: the shop
  chooses the card from its stock. Before, such an order was stuck once accepted.
- Shops whose prices follow Scryfall can keep a price of their own. Typing a
  price turns **Keep my price** on; neither the nightly update nor an import
  changes that price until it is turned off.
- When a shop takes missing cards off a hold, the total goes down with them, the
  customer's hold page marks them, and the customer gets a push notification
  that names them.
- A sold-out card keeps its page, and a search in the shop finds it, so
  customers can ask to hear when it is back. The shelf itself and the filters'
  choices still leave it out.
- Notifications give times on the shop's clock instead of in UTC, and a tap on
  one about a hold or special order opens that hold or order.
- The admin no longer says "Not collected in time" about a request nobody
  answered, and the customer app no longer shows developer instructions.
- Migration `0030_keep_price_and_hold_totals` adds `stock.keep_price` and
  corrects the totals of holds saved before.

### Orders, imports, search and sign-ins after a second review — 2026-12-28

- An accepted special order stays open until the shop or the customer closes it.
  It used to end by itself after 14 days, and the shop was not told.
- An exported list carries `exported_quantity`. Importing the list again leaves a
  count alone if cards were sold since and nobody edited that count. If both
  changed, the row is left out and the report says why. The check before any
  import names the cards whose count changes, with the old and new count.
- A search in a shop lists sold-out cards last. **Best match** puts the exact name
  first, then names that start with the search.
- Only the shop's own work on a card restarts the week after which it asks for a
  new count. Holds and the nightly price update no longer do.
- When part of a hold was collected and the rest ends, the customer's message
  names the cards that went back.
- A new password, by reset or from the Team page, ends every staff sign-in made
  with the old one. Everyone signs in once more after this version is published.

### Lists that could not be loaded — 2026-12-29

- Holds, special orders and restock alerts that cannot be loaded are tried again.
  If that fails too, the app says so and offers **Try again**. It used to look as
  if there were none.
- The downloaded Android app has its build number in the file name.

### New version message — 2026-12-29

- The Android app says on its home page when a newer version can be downloaded.
  Phones do not update an app installed from the website by themselves.

### Card request form — 2026-12-28

- The set and language lists open below their row and scroll by themselves. They
  used to push the collector number and everything after it off the screen.

### Android app link — 2026-12-28

- **Get the Android app** is now at the top of the website's home page.

### Android app for customers — 2026-12-28

- GitHub can build the signed Android app for the live site, as an APK and as a
  bundle for Google Play. Every build gets a higher version code.
- The website offers the app for download to visitors on Android. GitHub hosts
  it as a public release.
- `mobile/scripts/create-signing-key.sh` makes the signing key once and gives
  GitHub its copy, see "Android customer app" in
  [`mobile/README.md`](mobile/README.md).

### Android app — 2026-12-28

- GitHub builds an installable Android test app. It has its own icon,
  notification icon and start screen, follows the phone's dark mode, and asks
  for no storage or overlay permission.
- The server can read the Firebase key from `CARDTRACKER_FCM_CREDENTIALS_JSON`,
  for hosts without a disk. The project ID comes from the key.
- An open hold page asks for news every 15 seconds instead of every minute, and
  at once when a notification arrives or the customer returns to it.
- On Android the page makes room for the keyboard, so the field being filled in
  stays in sight, also in the filter and cancel windows.
- Notifications can be turned on after a fresh install on Android 13 and later:
  they were shown as blocked before the app had asked. When they are blocked, a
  button opens the device settings.
- Following the phone's light or dark mode no longer crashes the Android app.
- The strip with Android's own buttons follows the app's light or dark mode.
- Enter in the password field signs in. The account page no longer talks about
  native tokens where notifications are not available.

### Push notifications without the wait — 2026-12-28

- A push goes out right after the request or job that queued it. It used to wait
  for the notification job, which runs every 15 minutes on Vercel. The shop's
  request does not wait for the push provider.
- The job still sends retries, pushes held for quiet hours, and anything missed.
- Phones receive pushes only once the Firebase or APNs settings exist, see
  "Push notifications" in [`mobile/README.md`](mobile/README.md).

## Validation history

Latest staff API refactor validation (2026-12-03):

- `make coverage-backend`: 484 passed, 14 PostgreSQL tests skipped, 100%
  line/branch coverage.
- `make test-backend-postgres`: 498 passed with 100% coverage.
- `mypy app tests` and Ruff checks are clean.
- `make contracts-check`: no OpenAPI or generated TypeScript drift.

Latest CI and operations hardening validation (2026-12-03):

- `pre-commit run --all-files`: all hooks pass.
- `make docs-check`: 107 local links resolve.
- `make audit-backend`: no known vulnerabilities in a clean environment.
- `make contracts-check`: no generated contract drift.
- `make test-backend`: 484 passed, 14 PostgreSQL tests skipped.
- The PostgreSQL RLS assertion passed on all 14 protected tables, including
  enabled, forced, and policy checks.
- The backend Docker image built, runs as uid 10001 (`appuser`), and imports
  the application.

Latest documentation restructure validation (2026-12-03):

- All relative Markdown links resolve.
- `pre-commit run --all-files`: all hooks pass.
- `make contracts-check`: no generated contract drift.

Latest stock-import validation (2026-11-07):

- Scryfall-based stock pricing is configurable in Shop Settings and is applied
  to existing stock immediately when rules change, then refreshed nightly.
  Markups use Scryfall market prices as the baseline, so repricing does not
  compound the previous sale price.
- Existing catalog databases created before market prices were saved need one
  refresh from the Scryfall worker or a full default-cards import. The Settings
  save response now reports how many stock prices changed and how many rows
  lacked a finish-specific market price.
- Shop owners can configure the strict upward rounding increment in whole
  currency units. It defaults to 5 (prices advance to amounts ending in 0 or 5)
  and changing it immediately reprices existing eligible stock.
- Diagnosed the local database: all 120,045 catalog cards lacked stored market
  prices. Re-imported 120,042 cards with prices, then repriced 1,330 existing
  stock rows; 5 rows had no matching market price and retained their prior
  prices.
- Applied the new default 5-unit rounding to local stock: 455 prices changed;
  all 1,335 stock rows now use whole-currency prices divisible by 5.
- Backend SQLite suite passed with 100% statement and branch coverage; 13
  PostgreSQL-only tests were skipped because their test URLs were not
  configured. Backend Ruff lint, changed-file formatting, and mypy passed.
- Admin typecheck, lint, production build, and Vitest coverage passed after
  moving the pricing controls out of the stock-import panel: 23 tests and 100%
  statement, branch, function, and line coverage.
- Root cause of the “No catalog card” errors: the API database had only three
  catalog rows. Loaded the Scryfall default-cards dataset into the configured
  local API database (**120,042 cards**); `FRA` / `384` resolves to Plains.
- A stock-import dry run for `Plains,FRA,384` now reports one created row and no
  errors. The backend setup guide now makes loading the catalog into the same
  database used by the API a prerequisite.
- The uploaded `bulk.csv` parses as **1,332 rows with no parse or duplicate
  variant errors**. Stock was not changed during validation.
- `python3 -m pytest -q backend/tests`: passed; 13 PostgreSQL-only tests skipped
  because their test URLs were not configured.
- `python3 -m ruff check` on the changed backend files: passed.
- Alembic upgrade through `0009_stock_import_pricing`: passed on a temporary
  SQLite database; the new settings column was verified.
- Admin ESLint, TypeScript, Vitest (**23 passed**), and production build:
  passed.
- Admin Playwright smoke suite: **8 passed**, run on alternate port 5174
  because port 5173 was already occupied.
- The daily-rate provider returned a valid EUR/RSD quote for the current
  published date.

Latest stock-archive validation (2026-11-08):

- Backend suite: **333 passed, 13 PostgreSQL-only skipped**, 100% statement and
  branch coverage. The new `tests/test_stock_archive.py` covers archive-all,
  tenant scoping, reserved-copy reporting, reservation completion after
  archiving, blocked new holds/edits and special-order conversion, manual
  restore, create/import restore, archived export, dashboard counts, repricing,
  and restock suppression.
- Backend Ruff check and formatting: clean.
- Alembic `0011_stock_archive` upgrade → downgrade to `0010` → upgrade verified
  on a temporary SQLite database; `archived_at` and
  `ix_stock_tenant_archived` appear and disappear with the revision.
- Admin ESLint, TypeScript, Vitest (**23 passed**, 100% logic coverage), and
  production build: clean. Playwright smoke suite: **9 passed**, including the
  archive confirmation and archived-view navigation.
- Mobile TypeScript and ESLint: clean; Vitest **49 passed**, 100%
  statements/branches/functions/lines.
- `contracts/openapi.json` and the generated `contracts/schema.d.ts` were regenerated
  from the running app; no manual API type edits.

Latest archive deletion/retention validation (2026-11-09):

- Backend suite: **347 passed, 13 PostgreSQL-only skipped**, 100% statement and
  branch coverage. `tests/test_stock_archive.py` additionally covers single and
  bulk deletion, active-hold skipping, tenant isolation, reservation-history
  preservation after stock removal, retention settings and validation, manual
  purge, lazy purge on the archived listing, and defensive handling of open
  reservations whose stock row disappeared.
- Backend Ruff check/formatting and mypy: clean.
- Alembic `0012_archive_retention` upgrade → downgrade to `0011` → upgrade
  verified on a temporary SQLite database; the retention column/check and
  nullable `SET NULL` stock foreign key appear and disappear with the revision.
  The local development database was migrated to `0012_archive_retention`.
- Admin ESLint, TypeScript, Vitest (**23 passed**), production build: clean.
  Playwright smoke suite: **9 passed**, including the archived delete-all
  confirmation and the retention field round-trip.
- Mobile TypeScript and ESLint: clean; Vitest **49 passed**, 100%
  statements/branches/functions/lines.
- `contracts/openapi.json` and the generated `contracts/schema.d.ts` were regenerated
  from the app; no manual API type edits.

Latest staff notification validation (2026-11-13):

- Backend suite: **384 passed, 13 PostgreSQL-only skipped**, 100% statement and
  branch coverage. The new `tests/test_staff_notifications.py` covers inbox
  listing and pagination, unread counts, mark-one/mark-all read, tenant and user
  isolation, inactive-staff filtering, every staff render kind, and the
  reservation/expiry/special-order enqueue paths.
- Backend with PostgreSQL test URLs: **397 passed**, 100% statement and branch
  coverage.
- Admin ESLint, TypeScript, Vitest (**23 passed**, 100% logic coverage), and
  production build: clean. Playwright smoke suite: **9 passed**, including the
  staff notification list, unread badge, mark-all-read, and all prior flows.
- Mobile TypeScript and ESLint: clean; Vitest **54 passed**, 100%
  statements/branches/functions/lines.
- Root Ruff lint/format and mypy: clean.
- `contracts/openapi.json` and the generated `contracts/schema.d.ts` were regenerated
  from the running app; the staff notification endpoints and schemas are
  present with no manual API type edits.

Latest customer password auth validation (2026-11-13):

- Backend SQLite suite: **397 passed, 13 PostgreSQL-only skipped**, 100%
  statement and branch coverage (4,232 statements, 1,036 branches). Backend
  with PostgreSQL test URLs: **410 passed**, 100% statement and branch coverage.
  The new `tests/test_customer_passwords.py` covers signup verification,
  password login, reset, change, per-purpose OTP isolation, rate limits, and
  refresh-token revocation after credential changes.
- Migration `0014_customer_auth_purposes` adds `customer_otp_challenges.purpose`
  (server default `login`) and `ix_otp_email_purpose_created`. Responses expose
  `CustomerOut.has_password`; no new password column was needed because
  `users.password_hash` already existed for staff accounts.
- `contracts/openapi.json` and the generated `contracts/schema.d.ts` were regenerated
  from the running app; the login/signup/reset/change endpoints and the
  `has_password` field are present with no manual API type edits.
- Alembic head is now `0014_customer_auth_purposes`.
- Mobile TypeScript, ESLint, and production web export: clean. Vitest:
  **54 passed, 100% statements/branches/functions/lines**. Playwright:
  **2 passed** (forced sign-in, and protected-route redirect).
- Backend Ruff lint/format and mypy on changed code: clean; two pre-existing
  mypy errors remain in `tests/test_scryfall_refresh.py` and `api/staff.py`.

Latest email authenticity validation (2026-11-13):

- Backend SQLite suite: **411 passed, 13 PostgreSQL-only skipped**, 100% line
  and branch coverage. Backend with PostgreSQL test URLs: **424 passed**, 100%.
- `tests/test_email_validation.py` adds 14 tests for normalization, disposable
  providers (including subdomains), MX success, NXDOMAIN/NoAnswer rejection,
  transient DNS failures, the development/production reserved-domain split, the
  disabled-check switch, caching, API 422 responses, and demo-seed rejection.
- Verified against real DNS: `gmail.com` and `outlook.com` accepted;
  `mailinator.com` and a nonexistent domain rejected.
- Ruff lint/format and mypy on the changed backend files: clean.
- No mobile code change was needed; the API client already displays the 422
  detail in the sign-in, create-account, reset, and email-change error text.

Latest wishlist and platform-polish validation (2026-11-30):

- Backend SQLite suite: **478 passed, 14 PostgreSQL-only skipped**, 100% line
  and branch coverage. With the local PostgreSQL test URLs exported the full
  suite is **492 passed**, 100% line and branch, and the PostgreSQL-only set is
  **14 passed**. The new `tests/test_wishlist.py` covers idempotent
  add/list/remove, account-only sync, stock-arrival dedupe per stock row, push
  payloads, unavailable stock, and rendered notification titles.
- Backend Ruff lint/format and mypy: clean. Alembic upgrades through
  `0023_wishlist_items` verified on both SQLite and PostgreSQL.
- `contracts/openapi.json` and `contracts/schema.d.ts` were regenerated from the
  FastAPI app; the wishlist endpoints and schemas are present with no manual
  type edits.
- Admin Vitest: **31 passed, 100% statements/branches/functions/lines**; admin
  TypeScript, lint, and production build are clean (two pre-existing fast-refresh
  warnings remain in `src/state/locale.tsx` and `src/state/preferences.tsx`).
  Admin Playwright: **9 passed**.
- Mobile Vitest: **68 passed, 100% statements/branches/functions/lines**; mobile
  TypeScript and ESLint are clean, `expo-doctor` is **20/20**, and the production
  web export passes. Playwright browser smoke: **2 passed** for the forced
  sign-in gate and protected-route redirect. The new wishlist state, screen,
  row, stock heart, card-detail action, home shortcut, and account copy are
  wired into the existing Expo Router/query structure.
- The wishlist is local-first on the device; signed-in saves/removals sync to the
  account, and guest entries are pushed to the account on sign-in. Guests keep
  the list but receive no remote stock notice.
- Existing earlier work in the same dirty tree was rechecked in the full suite:
  customer hold deletion, activity-log retention, partial-string card search,
  sold-today money total, reservation not-found completion, and favorite-shop
  notification UX.

Latest cancellation-policy validation (2026-12-02):

- Customers may cancel only while a hold is `REQUESTED`; once the shop confirms
  or marks it ready the server rejects the request and directs the customer to
  the shop. The owner can opt in to after-confirmation cancellation with
  `allow_customer_cancel_after_confirm` (default off), and the flag is returned
  by `StaffShopOut` so the admin Settings form reads the persisted value.
- Customer and guest cancellations require a reason from the fixed enum, with a
  short note when `OTHER` is chosen; staff cancellations record the same reason
  and timestamps. Reliability is a staff-only 30-day summary, never a customer
  rating, and excludes pre-confirmation expiries and staff cancellations.
- Backend SQLite suite: **484 passed, 14 PostgreSQL-only skipped**, 100% line
  and branch coverage. With the local PostgreSQL test URLs exported the full
  suite is **498 passed**, 100% line and branch, and the PostgreSQL-only set is
  **14 passed**. `tests/test_cancellation_policy.py` covers reason validation,
  the pre-confirmation gate, the owner opt-in, staff reason/timestamps,
  reliability labels/counts, and the staff-only endpoint.
- Ruff lint/format and mypy: clean. Alembic `0024_cancellation_policy` was
  verified with downgrade/upgrade on both SQLite and PostgreSQL; RLS remains
  enabled and forced on all tenant tables that use it.
- `contracts/openapi.json` and `contracts/schema.d.ts` were regenerated. Admin has
  a reason picker, cancellation detail, internal reliability summary, and the
  owner opt-in; TypeScript and lint are clean apart from the two pre-existing
  fast-refresh warnings.
- Mobile has `can_cancel`-driven actions, a six-option reason sheet with a note
  for `OTHER`, and updated hold/cart copy. TypeScript and ESLint are clean;
  Vitest is **74 passed**.
- Final full sweep on 2026-12-02: backend SQLite suite exit 0, admin production
  build plus Playwright **9 passed**, mobile TypeScript/ESLint/Vitest
  (**74 passed**)/web export/`expo-doctor` (**20/20**), and root suite
  **351 passed**.

The Python coverage floors are 100% line and branch for both the root and
backend suites. Admin and mobile keep their explicitly included logic/API
client modules at 100%; admin screens are covered by Playwright rather than
line instrumentation. SQLite and PostgreSQL both reach the backend gate.

Useful commands:

```bash
# Root legacy desktop app + coverage
make check
make cov
make test-all           # full matrix (root/backend/admin/mobile/Postgres/SQL Server)
make test-matrix        # tox over installed Python interpreters (uv can install them)

# Backend
cd backend
../.venv/bin/ruff check .
../.venv/bin/ruff format --check .
../.venv/bin/mypy app tests
../.venv/bin/python -m pytest --cov=app --cov-branch --cov-report=term-missing
./scripts/test_backend_postgres.sh  # from the repository root

# Admin
cd admin
npm run lint
npm run typecheck
npm run test:coverage
npm run build
find dist -name '*.map'      # must print nothing
npm run test:e2e

# Mobile
cd mobile
npm run lint
npm run typecheck
npm run test:coverage
npm run export:web
npm run doctor
```

PostgreSQL verification uses `backend/scripts/local_postgres.sh`; export the
admin and non-owner app URLs as described in `backend/README.md`, or use
`./scripts/test_backend_postgres.sh`, which starts the portable server and
applies the URLs. Without those variables the SQLite run reports 14
PostgreSQL-test skips; with the local server and both URLs exported it reports
498 passed, including 14 PostgreSQL-only tests. CI supplies a real non-owner role.
