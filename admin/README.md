# Card Tracker — Shop admin

Responsive web admin for shop owners and staff. It is a thin client over the
platform API: all stock, reservation, and tenant rules live in `backend/`.

Built with Vite, React, TypeScript, and TanStack Query. No UI framework, no
server-side rendering — that keeps one backend as the only source of truth.

The customer-facing Expo app lives in [`../mobile`](../mobile); this admin is
staff-only.

## Screens

The design follows the customer app: the same colours, type sizes, and light and
dark themes. From 1,000 px wide a page shows its list with the chosen item
beside it. On a phone it shows one of the two, with a way back, and the menu
moves to the bottom.

| Route | Purpose |
| --- | --- |
| `/login` | Shop address + email + password (staff JWT), new shop, forgotten password |
| `/` | Today: the people to help, longest wait first, then ready holds, opening status, sales today, and cards to count |
| `/reservations` | Holds by status, search by name, email, or code, and every step from the request to the counter |
| `/requests` | Special orders: send a price, decline, and put an accepted order on hold |
| `/stock` | Search, counts, prices, visibility, counter sales, counting again, add a card, CSV import and export, archive |
| `/notifications` | The signed-in person's inbox |
| `/settings?topic=…` | `shop`, `hours`, `holds`, `prices`, `code`, `team`, `activity`, `device`, and signing out |

`/team` and `/activity` lead to their settings topics. The open item is in the
address (`?open=`), so a reload or the back button keeps the place. Holds and
special orders are fetched again every 20 seconds.

**Holds.** The API accepts `REQUESTED → CONFIRMED → READY → COMPLETED`, with
cancellation from any active state. A request needs an answer for every card:
found or missing. Missing copies are released first with
`POST …/complete`, then the hold is confirmed. That call takes a line that is
left out as handed over in full, so the admin always sends every open line
(`src/lib/holds.ts`). Cancelling needs a reason, which the customer sees. Above
the cards, **Risk of cancelling** (low, medium, high, or not known yet) and its
counts sum up the customer's last 30 days in this shop. Only the team sees it. It
needs a customer account, because a guest's email is not verified.

**Card pictures.** `Thumb` enlarges every card picture: beside it while the mouse
rests on it, and over the whole page after a click or tap. A picture inside a
list button opens large without opening the item; from the keyboard, enlarge the
picture on the opened item.

**Counts.** Presses on − and + are saved together shortly after the last one,
with the count the server last had (`expected_quantity`). If a sale changed it
meanwhile, the save is refused and the new count is shown. A card that is
visible in the app and unchanged for a week appears under **To count**
(`/stock?stale=1`).

**Archive.** Archived cards are hidden from customers and from new holds, and
keep their history. One card can be archived, restored, or deleted; the menu
under **More** archives everything or empties the archive after a question.
Cards that are on hold for a customer are never deleted. Importing or adding the
same card again brings it back. Archived cards can be deleted by themselves
after a number of days (**Settings → Prices and archive**, 0 = keep forever).

**Import.** The page accepts the exported stock list and ManaBox collection
exports. ManaBox purchase prices are converted with the latest daily rate from
[Exchange Rate API](https://www.exchangerate-api.com), which the report shows.
The first press only checks the list; nothing is saved until the second.

**Settings.** Only the owner can save shop settings (`PATCH /v1/staff/settings`);
each topic sends only its own fields. Theme, clock style, and the starting view
of Stock belong to the device. The address is public only while **Show the
address to customers** is on. The shop code is made in the browser and opens
`https://app.cardtracker.local/shop/<slug>` (`VITE_PUBLIC_APP_BASE_URL`).

## Security and error handling

- Production builds set `sourcemap: false`; `npm run build` must leave no
  `.map` files in `dist/`.
- `public/_headers` ships a CSP and browser security headers for static hosts.
  Vite also applies dev/preview headers; the production host must serve the
  `_headers` file itself. If `VITE_API_BASE_URL` points at another origin, add
  that origin to `connect-src` in `public/_headers`.
- Client logging is development-only and sanitized. `src/lib/logger.ts` records
  only error type/status, never `ApiError.payload`, request bodies, tokens, or
  customer details. ESLint enforces `no-console` everywhere except that file.
- `ErrorBoundary` replaces a crashed screen with a reload fallback and global
  `error`/`unhandledrejection` handlers report sanitized metadata.

## Local development

Requires Node 22 and the backend running on port 8000.

```bash
cd admin
npm install
npm run dev          # http://127.0.0.1:5173
```

Vite proxies `/v1` to `http://127.0.0.1:8000`, so there is no CORS setup and no
API URL to configure. Override the proxy target with `CARDTRACKER_API_URL`, or
point the built app at another host with `VITE_API_BASE_URL`.

Seed a shop to sign in with:

```bash
cd backend
CARDTRACKER_AUTO_CREATE_TABLES=true ../.venv/bin/python -m app.cli.seed_demo \
  --slug bolt-shop --name "Bolt Shop" \
  --email owner@example.com --password secret-password
```

## Checks

Requires Node 22 and npm. Install once with `npm ci` (or `npm install` for a
local development tree).

```bash
npm run lint          # eslint, including no-console
npm run typecheck     # tsc --noEmit
npm run test:coverage # Vitest + 100% line/branch/function gate
npm run build         # typecheck + production bundle
find dist -name '*.map'   # must print nothing
npm run test:e2e      # Playwright, starts its own API and dev server
```

The Vitest gate covers `src/api/client.ts`,
`src/auth/session.ts`, and `src/lib/**` at **100% statements, branches,
functions, and lines**. UI screens are intentionally outside the line-coverage
set; the Playwright suite exercises them end to end.

The Playwright suite starts a throwaway API (`e2e/api-server.sh`) with a seeded
SQLite database and runs the real UI against it. It uses ports 8011
and 5174 by default so an API or Vite development server on the usual ports
does not block the tests. Override these with `CARDTRACKER_E2E_API_PORT` and
`CARDTRACKER_E2E_ADMIN_PORT` if needed:

- wrong password is rejected, then sign-in succeeds;
- adjusting stock is visible to the public storefront API;
- a reservation can be confirmed, marked ready, and completed, and stock is
  released exactly once;
- settings save and survive a reload (including the activity-log retention
  field and manual clear action), and the shop QR code and its deep link are
  rendered;
- a special order can be quoted, accepted by the customer, and converted into a
  confirmed reservation (stock availability drops by one);
- restock-alert demand appears as a "waiting" badge on the stock row.

It uses `CARDTRACKER_E2E_PYTHON` if set, otherwise `../.venv/bin/python`.

## API types

`../contracts/openapi.json` is a snapshot of the backend contract and
`../contracts/schema.d.ts` is generated from it, so request and response types
cannot drift by hand.

```bash
# preferred: generate from the app, no running API required
cd ../backend
python scripts/dump_openapi.py > ../contracts/openapi.json

cd ../admin
npm run api:types    # regenerate ../contracts/schema.d.ts

# or, with the API running on :8000
npm run api:dump
npm run api:types
```

`src/api/types.ts` gives those generated shapes short names.

## Known gaps

- Excel (`.xlsx`) stock import; CSV only for now.
- Roles beyond owner/staff.
- Push delivery (email only; the API outbox worker supports console, SMTP, and
  a pending-only `none` mode).
- Push notifications are not implemented; restock and special-order updates
  are email-based. The mobile app supports optional memory-only customer
  accounts and keeps guest metadata locally for signed-out use.
- Reports and per-shop subscription billing.
- No production client telemetry/error reporting endpoint; the logger is
  development-only and intentionally omits payloads.
- The queue/dashboard use 20-second polling rather than server-sent events or
  websockets.
- The production static host must serve `public/_headers` (or equivalent CSP and
  security headers); Vite only applies them in dev/preview.
- The API rate limiter is in-process, so it assumes a single worker for now.
